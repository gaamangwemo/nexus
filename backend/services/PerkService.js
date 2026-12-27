const crypto = require('crypto');

/**
 * Teacher rewards ("Perk Shop") business rules.
 *
 * Perks can only be bought with credits EARNED BY TEACHING. Purchased
 * (Stripe) and welcome-bonus credits are excluded so that perks can't be
 * used to launder card payments into vouchers.
 *
 * Earned credits are derived from the ledger: payouts that came out of
 * escrow (from_user_id IS NULL) as session payments or admin releases.
 * User-created ledger rows always carry the caller's id in from_user_id,
 * so this figure cannot be forged through the public transactions API.
 */

const MONTHLY_VOUCHER_CAP = 4;
const EVENT_CANCEL_CUTOFF_HOURS = 24;

// Unambiguous alphabet (no 0/O, 1/I/L)
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const round2 = (n) => Math.round(n * 100) / 100;

function generateCode(prefix) {
  const bytes = crypto.randomBytes(8);
  let body = '';
  for (let i = 0; i < 8; i++) {
    body += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${prefix}-${body.slice(0, 4)}-${body.slice(4)}`;
}

class PerkError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Perk balance = min(wallet balance, earned teaching credits − net perk spend).
 */
async function getPerkBalance(db, userId) {
  const result = await db.query(
    `SELECT
       (SELECT COALESCE(time_credits, 0) FROM users WHERE id = $1) AS time_credits,
       (SELECT COALESCE(SUM(credits), 0) FROM transactions
         WHERE to_user_id = $1 AND from_user_id IS NULL
           AND transaction_type IN ('session_payment', 'admin_release')) AS earned_total,
       (SELECT COALESCE(SUM(credits), 0) FROM transactions
         WHERE from_user_id = $1 AND to_user_id IS NULL
           AND transaction_type = 'perk_redemption') AS perk_spent,
       (SELECT COALESCE(SUM(credits), 0) FROM transactions
         WHERE to_user_id = $1 AND from_user_id IS NULL
           AND transaction_type = 'perk_refund') AS perk_refunded`,
    [userId]
  );
  const row = result.rows[0];
  const timeCredits = parseFloat(row.time_credits) || 0;
  const earnedTotal = parseFloat(row.earned_total) || 0;
  const netSpent = (parseFloat(row.perk_spent) || 0) - (parseFloat(row.perk_refunded) || 0);
  const earnedAvailable = Math.max(0, round2(earnedTotal - netSpent));
  return {
    timeCredits,
    earnedTotal: round2(earnedTotal),
    perkSpent: round2(netSpent),
    spendable: round2(Math.min(timeCredits, earnedAvailable)),
  };
}

/** Users with an open report against them can't buy perks until it's resolved. */
async function assertEligible(db, userId) {
  const reports = await db.query(
    `SELECT 1 FROM reports
      WHERE reported_user_id = $1 AND status IN ('pending', 'under_review')
      LIMIT 1`,
    [userId]
  );
  if (reports.rows.length > 0) {
    throw new PerkError(
      'Rewards are paused while a report about your account is being reviewed.',
      403
    );
  }
}

/**
 * Deduct perk credits from a user's wallet and write the ledger entry.
 * Must run inside a transaction (locks the user row).
 */
async function chargeCredits(client, userId, amount, description) {
  await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
  const balance = await getPerkBalance(client, userId);
  if (balance.spendable + 0.0001 < amount) {
    throw new PerkError(
      `Not enough earned teaching credits. This costs ${amount} but you have ${balance.spendable.toFixed(2)} available for rewards.`
    );
  }
  await client.query(
    'UPDATE users SET time_credits = time_credits - $1 WHERE id = $2',
    [amount, userId]
  );
  await client.query(
    `INSERT INTO transactions (from_user_id, to_user_id, credits, transaction_type, description)
     VALUES ($1, NULL, $2, 'perk_redemption', $3)`,
    [userId, amount, description]
  );
}

async function refundCredits(client, userId, amount, description) {
  await client.query(
    'UPDATE users SET time_credits = time_credits + $1 WHERE id = $2',
    [amount, userId]
  );
  await client.query(
    `INSERT INTO transactions (from_user_id, to_user_id, credits, transaction_type, description)
     VALUES (NULL, $1, $2, 'perk_refund', $3)`,
    [userId, amount, description]
  );
}

/** Lazily mark unused perks past their expiry date as expired. */
async function expireStalePerks(db, userId = null) {
  await db.query(
    `UPDATE user_perks SET status = 'expired'
      WHERE status = 'available' AND expires_at < NOW()
        ${userId ? 'AND user_id = $1' : ''}`,
    userId ? [userId] : []
  );
}

/** The learning discount that would apply to the user's next request, if any. */
async function findAvailableDiscount(db, userId, { lock = false } = {}) {
  const result = await db.query(
    `SELECT * FROM user_perks
      WHERE user_id = $1 AND perk_type = 'learning_discount'
        AND status = 'available' AND expires_at > NOW()
      ORDER BY discount_percent DESC, expires_at ASC
      LIMIT 1
      ${lock ? 'FOR UPDATE' : ''}`,
    [userId]
  );
  return result.rows[0] || null;
}

function discountCreditsFor(totalCredits, percent) {
  return round2((parseFloat(totalCredits) * percent) / 100);
}

/**
 * Release a reserved discount back to the learner (request declined or
 * cancelled before the teacher accepted, so nothing was charged).
 */
async function releaseReservedDiscount(client, exchangeId) {
  await client.query(
    `UPDATE user_perks SET status = 'available', exchange_request_id = NULL
      WHERE exchange_request_id = $1 AND status = 'reserved'`,
    [exchangeId]
  );
  await client.query(
    `UPDATE exchange_requests SET discount_perk_id = NULL, discount_credits = 0
      WHERE id = $1`,
    [exchangeId]
  );
}

/**
 * How much of an escrow refund belongs to the learner. When a discount was
 * applied the platform funded part of escrow, so the learner only gets back
 * their own proportional share; the platform-funded part is simply retired.
 */
function learnerRefundShare(exchange, escrowAmount) {
  const total = parseFloat(exchange.total_credits) || 0;
  const discount = parseFloat(exchange.discount_credits) || 0;
  if (!discount || !total) return escrowAmount;
  return round2(escrowAmount * ((total - discount) / total));
}

module.exports = {
  MONTHLY_VOUCHER_CAP,
  EVENT_CANCEL_CUTOFF_HOURS,
  PerkError,
  generateCode,
  getPerkBalance,
  assertEligible,
  chargeCredits,
  refundCredits,
  expireStalePerks,
  findAvailableDiscount,
  discountCreditsFor,
  releaseReservedDiscount,
  learnerRefundShare,
  round2,
};
