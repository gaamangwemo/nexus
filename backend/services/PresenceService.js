const { authenticateSocketToken } = require('../middleware/auth');
const { query } = require('../config/database');

const presenceRoom = (userId) => `presence:${userId}`;
const userIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const getSocketToken = (socket) => {
  const authToken = socket.handshake.auth && socket.handshake.auth.token;
  if (typeof authToken === 'string' && authToken.length > 0) return authToken;

  const cookieHeader = socket.handshake.headers.cookie || '';
  const authCookie = cookieHeader.split(';').map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith('auth_token='));
  return authCookie ? authCookie.slice('auth_token='.length) : null;
};

function initializePresence(io) {
  const activeSockets = new Map();

  io.use(async (socket, next) => {
    const token = getSocketToken(socket);
    if (typeof token !== 'string' || token.length === 0) {
      return next(new Error('Authentication required'));
    }

    try {
      const user = await authenticateSocketToken(token);
      socket.data.userId = user.id;
      next();
    } catch (error) {
      if (error.name !== 'JsonWebTokenError' && error.name !== 'TokenExpiredError') {
        console.error('Socket authentication failed:', error);
      }
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId;
    let sockets = activeSockets.get(userId);
    const becameOnline = !sockets || sockets.size === 0;
    if (!sockets) {
      sockets = new Set();
      activeSockets.set(userId, sockets);
    }
    sockets.add(socket.id);

    if (becameOnline) {
      io.to(presenceRoom(userId)).emit('presence:update', {
        userId,
        online: true,
        lastActiveAt: null
      });
    }

    socket.on('presence:watch', async (requestedIds, acknowledge) => {
      const respond = typeof acknowledge === 'function' ? acknowledge : () => {};
      const ids = Array.isArray(requestedIds)
        ? [...new Set(requestedIds.filter((id) => typeof id === 'string' && userIdPattern.test(id)))]
            .filter((id) => id !== userId)
            .slice(0, 100)
        : [];

      try {
        const relatedUsers = await query(
          `SELECT DISTINCT related.user_id::text AS user_id
           FROM (
             SELECT CASE WHEN requester_id = $1::uuid THEN instructor_id ELSE requester_id END AS user_id
             FROM exchange_requests
             WHERE requester_id = $1::uuid OR instructor_id = $1::uuid
             UNION
             SELECT CASE WHEN sender_id = $1::uuid THEN receiver_id ELSE sender_id END AS user_id
             FROM messages
             WHERE sender_id = $1::uuid OR receiver_id = $1::uuid
             UNION
             SELECT other_participant.user_id
             FROM cycle_participants current_participant
             JOIN cycle_participants other_participant
               ON other_participant.cycle_id = current_participant.cycle_id
             WHERE current_participant.user_id = $1::uuid
           ) related
           WHERE related.user_id = ANY($2::uuid[])`,
          [userId, ids]
        );
        const allowedIds = relatedUsers.rows.map((row) => row.user_id);

        for (const previousId of socket.data.watchedUserIds || []) {
          socket.leave(presenceRoom(previousId));
        }
        socket.data.watchedUserIds = allowedIds;
        for (const watchedId of allowedIds) {
          socket.join(presenceRoom(watchedId));
        }

        const lastActiveResult = allowedIds.length
          ? await query(
              'SELECT id::text AS user_id, last_active_at FROM users WHERE id = ANY($1::uuid[])',
              [allowedIds]
            )
          : { rows: [] };
        const lastActiveByUserId = new Map(
          lastActiveResult.rows.map((row) => [row.user_id, row.last_active_at])
        );

        respond({
          statuses: allowedIds.map((watchedId) => ({
            userId: watchedId,
            online: (activeSockets.get(watchedId)?.size || 0) > 0,
            lastActiveAt: lastActiveByUserId.get(watchedId) || null
          }))
        });
      } catch (error) {
        console.error('Failed to load user presence:', error);
        respond({ error: 'Failed to load presence' });
      }
    });

    socket.on('disconnect', async () => {
      const userSockets = activeSockets.get(userId);
      if (!userSockets) return;

      userSockets.delete(socket.id);
      if (userSockets.size > 0) return;
      activeSockets.delete(userId);

      try {
        const result = await query(
          'UPDATE users SET last_active_at = NOW() WHERE id = $1 RETURNING last_active_at',
          [userId]
        );

        if (activeSockets.has(userId)) return;
        io.to(presenceRoom(userId)).emit('presence:update', {
          userId,
          online: false,
          lastActiveAt: result.rows[0]?.last_active_at || null
        });
      } catch (error) {
        console.error('Failed to update last active time:', error);
        io.to(presenceRoom(userId)).emit('presence:update', {
          userId,
          online: false,
          lastActiveAt: null
        });
        io.to(presenceRoom(userId)).emit('presence:error', {
          message: 'Could not save last active time'
        });
      }
    });
  });
}

module.exports = { initializePresence };
