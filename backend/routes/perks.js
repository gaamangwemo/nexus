const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { query, getClient } = require('../config/database');
const { authenticateToken } = require('../middleware/auth');
const { authenticateAdmin } = require('../middleware/adminAuth');
const PerkService = require('../services/PerkService');

const router = express.Router();
const { PerkError } = PerkService;

const handleError = (res, error, fallback) => {
  if (error instanceof PerkError) {
    return res.status(error.status).json({ message: error.message });
  }
  if (error.code === '23505') {
    return res.status(409).json({ message: 'You already have a ticket for this event' });
  }
  console.error(fallback, error);
  return res.status(500).json({ message: fallback });
};

const notify = (db, userId, title, message) =>
  db.query(
    `INSERT INTO notifications (user_id, title, message, notification_type)
     VALUES ($1, $2, $3, 'reward')`,
    [userId, title, message]
  );

// ============================================================================
// STUDENT ENDPOINTS
// ============================================================================

// Perk balance + the discount that will apply to the next exchange request
router.get('/summary', authenticateToken, async (req, res) => {
  try {
    await PerkService.expireStalePerks({ query }, req.user.id);
    const balance = await PerkService.getPerkBalance({ query }, req.user.id);
    res.json({
      balance,
      nextDiscount: null,
    });
  } catch (error) {
    handleError(res, error, 'Failed to load rewards summary');
  }
});

// Everything purchasable: active offers and upcoming events
router.get('/shop', authenticateToken, async (req, res) => {
  try {
    const offers = await query(
      `SELECT o.id, o.perk_type, o.title, o.description, o.credit_cost, o.discount_percent,
              o.stock, o.valid_days,
              p.name AS partner_name, p.partner_type, p.campus, p.location,
              p.id AS partner_id, CASE WHEN p.logo_image IS NULL THEN NULL ELSE FLOOR(EXTRACT(EPOCH FROM p.image_updated_at))::bigint END AS partner_logo_version
         FROM perk_offers o
         LEFT JOIN partners p ON p.id = o.partner_id
        WHERE o.is_active = true
          AND o.perk_type = 'partner_voucher'
          AND (o.partner_id IS NULL OR p.is_active = true)
        ORDER BY o.perk_type, o.credit_cost`
    );
    const events = await query(
      `SELECT e.id, e.title, e.description, e.event_type, e.starts_at, e.location,
              e.capacity, e.credit_cost, CASE WHEN e.banner_image IS NULL THEN NULL ELSE FLOOR(EXTRACT(EPOCH FROM e.image_updated_at))::bigint END AS banner_version,
              (SELECT COUNT(*)::int FROM event_registrations r
                WHERE r.event_id = e.id AND r.status <> 'cancelled') AS seats_taken,
              EXISTS (SELECT 1 FROM event_registrations r
                WHERE r.event_id = e.id AND r.user_id = $1 AND r.status <> 'cancelled') AS is_registered
         FROM events e
        WHERE e.is_active = true AND e.starts_at > NOW()
        ORDER BY e.starts_at`,
      [req.user.id]
    );
    res.json({
      offers: offers.rows,
      events: events.rows,
      monthlyVoucherCap: PerkService.MONTHLY_VOUCHER_CAP,
    });
  } catch (error) {
    handleError(res, error, 'Failed to load the Perk Shop');
  }
});

// The user's own vouchers, discounts and event tickets
router.get('/mine', authenticateToken, async (req, res) => {
  try {
    await PerkService.expireStalePerks({ query }, req.user.id);
    const perks = await query(
      `SELECT up.id, up.perk_type, up.code, up.status, up.discount_percent, up.credits_paid,
              up.expires_at, up.redeemed_at, up.created_at, up.exchange_request_id,
              o.title, o.description,
              p.name AS partner_name, p.partner_type, p.campus, p.location,
              p.id AS partner_id, CASE WHEN p.logo_image IS NULL THEN NULL ELSE FLOOR(EXTRACT(EPOCH FROM p.image_updated_at))::bigint END AS partner_logo_version
         FROM user_perks up
         JOIN perk_offers o ON o.id = up.offer_id
         LEFT JOIN partners p ON p.id = o.partner_id
        WHERE up.user_id = $1
          AND up.perk_type = 'partner_voucher'
        ORDER BY (up.status IN ('available', 'reserved')) DESC, up.created_at DESC`,
      [req.user.id]
    );
    const tickets = await query(
      `SELECT r.id, r.ticket_code, r.status, r.credits_paid, r.created_at, r.checked_in_at,
              e.id AS event_id, e.title, e.event_type, e.starts_at, e.location, CASE WHEN e.banner_image IS NULL THEN NULL ELSE FLOOR(EXTRACT(EPOCH FROM e.image_updated_at))::bigint END AS banner_version
         FROM event_registrations r
         JOIN events e ON e.id = r.event_id
        WHERE r.user_id = $1
        ORDER BY (r.status = 'registered' AND e.starts_at > NOW()) DESC, e.starts_at DESC`,
      [req.user.id]
    );
    res.json({
      perks: perks.rows,
      tickets: tickets.rows,
      cancelCutoffHours: PerkService.EVENT_CANCEL_CUTOFF_HOURS,
    });
  } catch (error) {
    handleError(res, error, 'Failed to load your rewards');
  }
});

// Buy a learning discount or partner voucher
router.post('/offers/:offerId/buy', authenticateToken, async (req, res) => {
  const client = await getClient();
  const userId = req.user.id;
  try {
    await client.query('BEGIN');
    await PerkService.assertEligible(client, userId);

    const offerResult = await client.query(
      `SELECT o.*, p.name AS partner_name, p.is_active AS partner_active
         FROM perk_offers o
         LEFT JOIN partners p ON p.id = o.partner_id
        WHERE o.id = $1
        FOR UPDATE OF o`,
      [req.params.offerId]
    );
    const offer = offerResult.rows[0];
    if (!offer || !offer.is_active || (offer.partner_id && !offer.partner_active)) {
      throw new PerkError('This reward is no longer available', 404);
    }
    if (offer.perk_type === 'learning_discount') {
      throw new PerkError('Learning discounts are no longer available', 404);
    }
    if (offer.stock !== null && offer.stock <= 0) {
      throw new PerkError('This reward is out of stock for now');
    }

    if (offer.perk_type === 'partner_voucher') {
      const monthCount = await client.query(
        `SELECT COUNT(*)::int AS n FROM user_perks
          WHERE user_id = $1 AND perk_type = 'partner_voucher'
            AND created_at >= date_trunc('month', NOW())`,
        [userId]
      );
      if (monthCount.rows[0].n >= PerkService.MONTHLY_VOUCHER_CAP) {
        throw new PerkError(
          `You can claim up to ${PerkService.MONTHLY_VOUCHER_CAP} partner vouchers per month. Try again next month.`
        );
      }
    }

    const cost = parseFloat(offer.credit_cost);
    await PerkService.chargeCredits(client, userId, cost, `Perk Shop: ${offer.title}`);

    if (offer.stock !== null) {
      await client.query('UPDATE perk_offers SET stock = stock - 1 WHERE id = $1', [offer.id]);
    }

    const prefix = 'VCH';
    const perkResult = await client.query(
      `INSERT INTO user_perks
         (user_id, offer_id, perk_type, code, discount_percent, credits_paid, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW() + make_interval(days => $7))
       RETURNING *`,
      [userId, offer.id, offer.perk_type, PerkService.generateCode(prefix),
       offer.discount_percent, cost, offer.valid_days]
    );

    await notify(
      client,
      userId,
      'Reward claimed 🎉',
      `Your voucher for ${offer.partner_name} is ready. Show the code at the counter to redeem it.`
    );

    await client.query('COMMIT');
    const balance = await PerkService.getPerkBalance({ query }, userId);
    res.status(201).json({ perk: perkResult.rows[0], balance });
  } catch (error) {
    await client.query('ROLLBACK');
    handleError(res, error, 'Failed to claim reward');
  } finally {
    client.release();
  }
});

// Buy an event ticket
router.post('/events/:eventId/register', authenticateToken, async (req, res) => {
  const client = await getClient();
  const userId = req.user.id;
  try {
    await client.query('BEGIN');
    await PerkService.assertEligible(client, userId);

    const eventResult = await client.query(
      'SELECT * FROM events WHERE id = $1 FOR UPDATE',
      [req.params.eventId]
    );
    const event = eventResult.rows[0];
    if (!event || !event.is_active) throw new PerkError('Event not found', 404);
    if (new Date(event.starts_at) <= new Date()) throw new PerkError('This event has already started');

    const taken = await client.query(
      `SELECT COUNT(*)::int AS n FROM event_registrations
        WHERE event_id = $1 AND status <> 'cancelled'`,
      [event.id]
    );
    if (taken.rows[0].n >= event.capacity) throw new PerkError('This event is fully booked');

    const cost = parseFloat(event.credit_cost);
    await PerkService.chargeCredits(client, userId, cost, `Event ticket: ${event.title}`);

    const ticket = await client.query(
      `INSERT INTO event_registrations (event_id, user_id, ticket_code, credits_paid)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [event.id, userId, PerkService.generateCode('TKT'), cost]
    );

    await notify(client, userId, 'You\'re in! 🎟️',
      `Your ticket for "${event.title}" is confirmed. Show your ticket code at the door.`);

    await client.query('COMMIT');
    const balance = await PerkService.getPerkBalance({ query }, userId);
    res.status(201).json({ ticket: ticket.rows[0], balance });
  } catch (error) {
    await client.query('ROLLBACK');
    handleError(res, error, 'Failed to register for event');
  } finally {
    client.release();
  }
});

// Cancel a ticket (full refund up to 24 hours before the event)
router.post('/events/registrations/:registrationId/cancel', authenticateToken, async (req, res) => {
  const client = await getClient();
  const userId = req.user.id;
  try {
    await client.query('BEGIN');
    const regResult = await client.query(
      `SELECT r.*, e.title, e.starts_at
         FROM event_registrations r
         JOIN events e ON e.id = r.event_id
        WHERE r.id = $1 AND r.user_id = $2
        FOR UPDATE OF r`,
      [req.params.registrationId, userId]
    );
    const reg = regResult.rows[0];
    if (!reg || reg.status !== 'registered') throw new PerkError('Ticket not found', 404);

    const hoursUntil = (new Date(reg.starts_at) - new Date()) / 36e5;
    if (hoursUntil < PerkService.EVENT_CANCEL_CUTOFF_HOURS) {
      throw new PerkError(
        `Tickets can only be cancelled up to ${PerkService.EVENT_CANCEL_CUTOFF_HOURS} hours before the event.`
      );
    }

    await client.query(
      `UPDATE event_registrations SET status = 'cancelled' WHERE id = $1`,
      [reg.id]
    );
    await PerkService.refundCredits(client, userId, parseFloat(reg.credits_paid),
      `Event ticket refund: ${reg.title}`);

    await client.query('COMMIT');
    const balance = await PerkService.getPerkBalance({ query }, userId);
    res.json({ message: 'Ticket cancelled and credits refunded', balance });
  } catch (error) {
    await client.query('ROLLBACK');
    handleError(res, error, 'Failed to cancel ticket');
  } finally {
    client.release();
  }
});

// ============================================================================
// PARTNER REDEMPTION (used by shop staff at the counter; no account needed)
// ============================================================================

// Codes and PINs are guessable only by brute force, so throttle hard.
const redeemLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { message: 'Too many attempts. Please wait 15 minutes and try again.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Step 1 (confirm = false): check a code. Step 2 (confirm = true): mark redeemed.
router.post('/redeem', redeemLimiter, async (req, res) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    const pin = String(req.body.pin || '').trim();
    const confirm = req.body.confirm === true;
    const invalid = () => res.status(400).json({ message: 'Invalid voucher code or shop PIN' });

    if (!code || !pin) return invalid();

    const result = await query(
      `SELECT up.id, up.status, up.expires_at, up.redeemed_at,
              o.title, p.id AS partner_id, p.name AS partner_name, p.redemption_pin_hash, CASE WHEN p.logo_image IS NULL THEN NULL ELSE FLOOR(EXTRACT(EPOCH FROM p.image_updated_at))::bigint END AS partner_logo_version, p.is_active AS partner_active,
              u.first_name
         FROM user_perks up
         JOIN perk_offers o ON o.id = up.offer_id
         JOIN partners p ON p.id = o.partner_id
         JOIN users u ON u.id = up.user_id
        WHERE up.code = $1 AND up.perk_type = 'partner_voucher'`,
      [code]
    );
    const voucher = result.rows[0];
    // Same response for unknown code and wrong PIN, so codes can't be probed
    if (!voucher || !voucher.partner_active) return invalid();
    const pinOk = await bcrypt.compare(pin, voucher.redemption_pin_hash);
    if (!pinOk) return invalid();

    const details = {
      title: voucher.title,
      partnerName: voucher.partner_name,
      partnerId: voucher.partner_id,
      partnerLogoVersion: voucher.partner_logo_version,
      holderFirstName: voucher.first_name,
      expiresAt: voucher.expires_at,
    };

    if (voucher.status === 'redeemed') {
      return res.status(409).json({
        message: `Already redeemed on ${new Date(voucher.redeemed_at).toLocaleString()}`,
        voucher: details,
      });
    }
    if (voucher.status !== 'available' || new Date(voucher.expires_at) <= new Date()) {
      return res.status(410).json({ message: 'This voucher has expired', voucher: details });
    }

    if (!confirm) return res.json({ valid: true, voucher: details });

    // Conditional update makes double-redemption impossible even if two
    // staff members submit the same code at once.
    const updated = await query(
      `UPDATE user_perks SET status = 'redeemed', redeemed_at = NOW()
        WHERE id = $1 AND status = 'available' AND expires_at > NOW()
        RETURNING id`,
      [voucher.id]
    );
    if (updated.rows.length === 0) {
      return res.status(409).json({ message: 'This voucher was just redeemed', voucher: details });
    }
    res.json({ redeemed: true, voucher: details });
  } catch (error) {
    handleError(res, error, 'Failed to redeem voucher');
  }
});

// ============================================================================
// ADMIN ENDPOINTS
// ============================================================================

const isValidPin = (pin) => /^\d{4,8}$/.test(String(pin || ''));

router.get('/admin/overview', authenticateAdmin, async (req, res) => {
  try {
    const [partners, offers, events, stats] = await Promise.all([
      query(
        `SELECT p.id, p.name, p.partner_type, p.campus, p.location, p.is_active, p.created_at,
                CASE WHEN p.logo_image IS NULL THEN NULL ELSE FLOOR(EXTRACT(EPOCH FROM p.image_updated_at))::bigint END AS partner_logo_version,
                COUNT(up.id) FILTER (WHERE up.status = 'redeemed')::int AS redeemed_count
           FROM partners p
           LEFT JOIN perk_offers o ON o.partner_id = p.id
           LEFT JOIN user_perks up ON up.offer_id = o.id
          GROUP BY p.id
          ORDER BY p.created_at DESC`
      ),
      query(
        `SELECT o.*, p.name AS partner_name,
                COUNT(up.id)::int AS claimed_count,
                COUNT(up.id) FILTER (WHERE up.status IN ('redeemed', 'used'))::int AS used_count
           FROM perk_offers o
           LEFT JOIN partners p ON p.id = o.partner_id
           LEFT JOIN user_perks up ON up.offer_id = o.id
          WHERE o.perk_type = 'partner_voucher'
          GROUP BY o.id, p.name
          ORDER BY o.created_at DESC`
      ),
      query(
        `SELECT e.id, e.title, e.description, e.event_type, e.starts_at, e.location, e.capacity,
                e.credit_cost, e.is_active, e.created_at, CASE WHEN e.banner_image IS NULL THEN NULL ELSE FLOOR(EXTRACT(EPOCH FROM e.image_updated_at))::bigint END AS banner_version,
                COUNT(r.id) FILTER (WHERE r.status <> 'cancelled')::int AS seats_taken,
                COUNT(r.id) FILTER (WHERE r.status = 'attended')::int AS attended_count
           FROM events e
           LEFT JOIN event_registrations r ON r.event_id = e.id
          GROUP BY e.id
          ORDER BY e.starts_at DESC`
      ),
      query(
        `SELECT
           (SELECT COALESCE(SUM(credits), 0) FROM transactions WHERE transaction_type = 'perk_redemption')
             - (SELECT COALESCE(SUM(credits), 0) FROM transactions WHERE transaction_type = 'perk_refund')
             AS credits_spent,
           (SELECT COALESCE(SUM(credits), 0) FROM transactions WHERE transaction_type = 'perk_subsidy')
             AS discount_subsidy,
           (SELECT COUNT(*)::int FROM (
              SELECT user_id FROM user_perks UNION SELECT user_id FROM event_registrations
            ) x) AS unique_users`
      ),
    ]);
    res.json({
      partners: partners.rows,
      offers: offers.rows,
      events: events.rows,
      stats: stats.rows[0],
    });
  } catch (error) {
    handleError(res, error, 'Failed to load rewards overview');
  }
});

router.post('/admin/partners', authenticateAdmin, async (req, res) => {
  try {
    const { name, partnerType, campus, location, pin } = req.body;
    if (!name || !['coffee', 'bookstore'].includes(partnerType)) {
      return res.status(400).json({ message: 'Name and a valid partner type are required' });
    }
    if (!isValidPin(pin)) {
      return res.status(400).json({ message: 'Shop PIN must be 4–8 digits' });
    }
    const pinHash = await bcrypt.hash(String(pin), 10);
    const result = await query(
      `INSERT INTO partners (name, partner_type, campus, location, redemption_pin_hash)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, partner_type, campus, location, is_active, created_at`,
      [name.trim(), partnerType, campus || null, location || null, pinHash]
    );
    res.status(201).json({ partner: result.rows[0] });
  } catch (error) {
    handleError(res, error, 'Failed to create partner');
  }
});

router.patch('/admin/partners/:id', authenticateAdmin, async (req, res) => {
  try {
    const { isActive, pin } = req.body;
    if (pin !== undefined && !isValidPin(pin)) {
      return res.status(400).json({ message: 'Shop PIN must be 4–8 digits' });
    }
    const pinHash = pin !== undefined ? await bcrypt.hash(String(pin), 10) : null;
    const result = await query(
      `UPDATE partners
          SET is_active = COALESCE($1, is_active),
              redemption_pin_hash = COALESCE($2, redemption_pin_hash)
        WHERE id = $3
        RETURNING id, name, partner_type, campus, location, is_active, created_at`,
      [typeof isActive === 'boolean' ? isActive : null, pinHash, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Partner not found' });
    res.json({ partner: result.rows[0] });
  } catch (error) {
    handleError(res, error, 'Failed to update partner');
  }
});

router.post('/admin/offers', authenticateAdmin, async (req, res) => {
  try {
    const { perkType, partnerId, title, description, creditCost, discountPercent, stock, validDays } = req.body;
    const cost = parseFloat(creditCost);
    if (!title || !(cost > 0)) {
      return res.status(400).json({ message: 'Title and a positive credit cost are required' });
    }
    if (perkType === 'partner_voucher' && !partnerId) {
      return res.status(400).json({ message: 'Choose a partner for this voucher' });
    }
    if (perkType !== 'partner_voucher') {
      return res.status(400).json({ message: 'Invalid perk type' });
    }
    const result = await query(
      `INSERT INTO perk_offers
         (perk_type, partner_id, title, description, credit_cost, discount_percent, stock, valid_days)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        perkType,
        perkType === 'partner_voucher' ? partnerId : null,
        title.trim(),
        description || null,
        cost,
        perkType === 'learning_discount' ? Number(discountPercent) : null,
        stock === '' || stock === null || stock === undefined ? null : parseInt(stock, 10),
        parseInt(validDays, 10) || 30,
      ]
    );
    res.status(201).json({ offer: result.rows[0] });
  } catch (error) {
    handleError(res, error, 'Failed to create offer');
  }
});

router.patch('/admin/offers/:id', authenticateAdmin, async (req, res) => {
  try {
    // Every field is optional; only the ones sent are changed. Price changes
    // only affect future claims (each claim stores the credits it paid).
    const { isActive, stock, title, description, creditCost, validDays } = req.body;

    if (title !== undefined && !String(title).trim()) {
      return res.status(400).json({ message: 'Title cannot be empty' });
    }
    const cost = creditCost === undefined ? null : parseFloat(creditCost);
    if (creditCost !== undefined && !(cost > 0)) {
      return res.status(400).json({ message: 'Credit cost must be a positive number' });
    }
    const days = validDays === undefined ? null : parseInt(validDays, 10);
    if (validDays !== undefined && !(days > 0)) {
      return res.status(400).json({ message: 'Valid days must be at least 1' });
    }
    const unlimited = stock === null || stock === '';
    const stockValue = stock === undefined || unlimited ? null : Number(stock);
    if (stock !== undefined && !unlimited && !(Number.isInteger(stockValue) && stockValue >= 0)) {
      return res.status(400).json({ message: 'Stock must be a whole number (or empty for unlimited)' });
    }

    const result = await query(
      `UPDATE perk_offers
          SET is_active = COALESCE($1, is_active),
              stock = CASE WHEN $2::boolean THEN $3::int ELSE stock END,
              title = COALESCE($4, title),
              description = CASE WHEN $5::boolean THEN $6 ELSE description END,
              credit_cost = COALESCE($7, credit_cost),
              valid_days = COALESCE($8, valid_days)
        WHERE id = $9
        RETURNING *`,
      [
        typeof isActive === 'boolean' ? isActive : null,
        stock !== undefined,
        stockValue,
        title !== undefined ? String(title).trim() : null,
        description !== undefined,
        description !== undefined ? (String(description).trim() || null) : null,
        cost,
        days,
        req.params.id,
      ]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Offer not found' });
    res.json({ offer: result.rows[0] });
  } catch (error) {
    handleError(res, error, 'Failed to update offer');
  }
});

router.post('/admin/events', authenticateAdmin, async (req, res) => {
  try {
    const { title, description, eventType, startsAt, location, capacity, creditCost } = req.body;
    const cost = parseFloat(creditCost);
    const cap = parseInt(capacity, 10);
    if (!title || !location || !startsAt || !['workshop', 'meetup', 'talk'].includes(eventType)) {
      return res.status(400).json({ message: 'Title, type, date and location are required' });
    }
    if (!(cap > 0) || !(cost > 0)) {
      return res.status(400).json({ message: 'Capacity and credit cost must be positive' });
    }
    if (new Date(startsAt) <= new Date()) {
      return res.status(400).json({ message: 'Event date must be in the future' });
    }
    const result = await query(
      `INSERT INTO events (title, description, event_type, starts_at, location, capacity, credit_cost)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, title, description, event_type, starts_at, location, capacity, credit_cost, is_active, created_at`,
      [title.trim(), description || null, eventType, startsAt, location.trim(), cap, cost]
    );
    res.status(201).json({ event: result.rows[0] });
  } catch (error) {
    handleError(res, error, 'Failed to create event');
  }
});

router.patch('/admin/events/:id', authenticateAdmin, async (req, res) => {
  try {
    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') return res.status(400).json({ message: 'isActive is required' });

    const client = await getClient();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        'UPDATE events SET is_active = $1 WHERE id = $2 RETURNING id, title, description, event_type, starts_at, location, capacity, credit_cost, is_active, created_at',
        [isActive, req.params.id]
      );
      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Event not found' });
      }
      const event = result.rows[0];

      // Cancelling an upcoming event refunds every live ticket
      let refunded = 0;
      if (!isActive && new Date(event.starts_at) > new Date()) {
        const regs = await client.query(
          `UPDATE event_registrations SET status = 'cancelled'
            WHERE event_id = $1 AND status = 'registered'
            RETURNING user_id, credits_paid`,
          [event.id]
        );
        for (const r of regs.rows) {
          await PerkService.refundCredits(client, r.user_id, parseFloat(r.credits_paid),
            `Event cancelled: ${event.title}`);
          await notify(client, r.user_id, 'Event cancelled',
            `"${event.title}" was cancelled. Your ${parseFloat(r.credits_paid)} credits have been refunded.`);
        }
        refunded = regs.rows.length;
      }
      await client.query('COMMIT');
      res.json({ event, refunded });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (error) {
    handleError(res, error, 'Failed to update event');
  }
});

router.get('/admin/events/:id/registrations', authenticateAdmin, async (req, res) => {
  try {
    const result = await query(
      `SELECT r.id, r.ticket_code, r.status, r.created_at, r.checked_in_at,
              u.first_name, u.last_name, u.student_id
         FROM event_registrations r
         JOIN users u ON u.id = r.user_id
        WHERE r.event_id = $1
        ORDER BY r.created_at`,
      [req.params.id]
    );
    res.json({ registrations: result.rows });
  } catch (error) {
    handleError(res, error, 'Failed to load registrations');
  }
});

router.post('/admin/events/check-in', authenticateAdmin, async (req, res) => {
  try {
    const code = String(req.body.ticketCode || '').trim().toUpperCase();
    const result = await query(
      `UPDATE event_registrations r SET status = 'attended', checked_in_at = NOW()
         FROM events e, users u
        WHERE r.ticket_code = $1 AND r.status = 'registered'
          AND e.id = r.event_id AND u.id = r.user_id
        RETURNING r.id, e.title, u.first_name, u.last_name`,
      [code]
    );
    if (result.rows.length === 0) {
      const existing = await query(
        'SELECT status FROM event_registrations WHERE ticket_code = $1',
        [code]
      );
      const status = existing.rows[0]?.status;
      return res.status(400).json({
        message: status === 'attended' ? 'This ticket has already been checked in'
          : status === 'cancelled' ? 'This ticket was cancelled'
          : 'Ticket not found',
      });
    }
    res.json({ checkedIn: result.rows[0] });
  } catch (error) {
    handleError(res, error, 'Failed to check in ticket');
  }
});

// ============================================================================
// IMAGES (partner logos, event banners)
// ============================================================================

// Images arrive as compressed data URLs (same approach as skill images).
const MAX_IMAGE_BYTES = 700 * 1024;
const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

const parseImage = (value) => {
  if (value === null) return { ok: true, dataUrl: null };
  const match = typeof value === 'string' ? value.match(DATA_URL_RE) : null;
  if (!match) return { ok: false, message: 'Image must be a JPEG, PNG or WebP file' };
  if (Buffer.byteLength(match[2], 'base64') > MAX_IMAGE_BYTES) {
    return { ok: false, message: 'Image is too large (max 700 KB after compression)' };
  }
  return { ok: true, dataUrl: value };
};

const imageUploadRoute = (table, column) => async (req, res) => {
  try {
    const parsed = parseImage(req.body.image);
    if (!parsed.ok) return res.status(400).json({ message: parsed.message });
    const result = await query(
      `UPDATE ${table}
          SET ${column} = $1, image_updated_at = CASE WHEN $1::text IS NULL THEN NULL ELSE NOW() END
        WHERE id = $2
        RETURNING id, CASE WHEN ${column} IS NULL THEN NULL
                      ELSE FLOOR(EXTRACT(EPOCH FROM image_updated_at))::bigint END AS version`,
      [parsed.dataUrl, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Not found' });
    res.json({ id: result.rows[0].id, version: result.rows[0].version });
  } catch (error) {
    handleError(res, error, 'Failed to save image');
  }
};

// Public on purpose: logos and banners are advertising shown on <img> tags.
// The ?v= version in the URL changes on every upload, so cache aggressively.
const imageServeRoute = (table, column) => async (req, res) => {
  try {
    const result = await query(`SELECT ${column} AS img FROM ${table} WHERE id = $1`, [req.params.id]);
    const match = result.rows[0]?.img?.match(DATA_URL_RE);
    if (!match) return res.status(404).json({ message: 'No image' });
    res.setHeader('Content-Type', match[1]);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    // Frontend runs on a different origin than the API
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(Buffer.from(match[2], 'base64'));
  } catch (error) {
    handleError(res, error, 'Failed to load image');
  }
};

router.put('/admin/partners/:id/logo', authenticateAdmin, imageUploadRoute('partners', 'logo_image'));
router.put('/admin/events/:id/banner', authenticateAdmin, imageUploadRoute('events', 'banner_image'));
router.get('/images/partners/:id', imageServeRoute('partners', 'logo_image'));
router.get('/images/events/:id', imageServeRoute('events', 'banner_image'));

module.exports = router;
