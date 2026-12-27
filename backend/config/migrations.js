const fs = require('fs');
const path = require('path');
const { query } = require('./database');

// Idempotent migrations applied on server startup.
// Each entry must be safe to run repeatedly (use IF NOT EXISTS / IF EXISTS).
const migrations = [
  {
    name: 'add_is_suspended_to_users',
    sql: `
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN NOT NULL DEFAULT false;
    `,
  },
  {
    name: 'add_password_changed_at_to_users',
    sql: `
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP WITH TIME ZONE;
    `,
  },
  {
    name: 'add_last_active_at_to_users',
    sql: `
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMP WITH TIME ZONE;
    `,
  },
  {
    name: 'create_user_skills_table',
    sql: `
      CREATE TABLE IF NOT EXISTS user_skills (
        id SERIAL PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        skill_name VARCHAR(200) NOT NULL,
        proficiency_level VARCHAR(20) DEFAULT 'intermediate',
        years_of_experience INTEGER,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `,
  },
  {
    name: 'add_meeting_ended_to_sync_exchange_sessions',
    sql: `
      ALTER TABLE sync_exchange_sessions
        ADD COLUMN IF NOT EXISTS meeting_ended BOOLEAN NOT NULL DEFAULT FALSE;
      UPDATE sync_exchange_sessions
        SET meeting_ended = TRUE
        WHERE status = 'completed' AND meeting_ended = FALSE;
    `,
  },
  {
    // Ensure ratings reflect both async exchange_reviews and sync cycle_reviews.
    // Re-creates the unified rating trigger and backfills users.total_rating /
    // rating_count from all existing reviews.
    name: 'unified_user_rating_trigger_and_backfill',
    sql: `
      CREATE OR REPLACE FUNCTION update_user_rating_from_all_reviews()
      RETURNS TRIGGER AS $$
      DECLARE
          avg_rating DECIMAL(3,2);
          total_count INTEGER;
      BEGIN
          SELECT
              COALESCE(AVG(rating::DECIMAL), 0),
              COUNT(*)
          INTO avg_rating, total_count
          FROM (
              SELECT rating FROM exchange_reviews WHERE reviewee_id = NEW.reviewee_id
              UNION ALL
              SELECT rating FROM cycle_reviews WHERE reviewee_id = NEW.reviewee_id
          ) all_reviews;

          UPDATE users
          SET total_rating = avg_rating, rating_count = total_count
          WHERE id = NEW.reviewee_id;
          RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS update_user_rating_on_exchange_review ON exchange_reviews;
      CREATE TRIGGER update_user_rating_on_exchange_review
          AFTER INSERT OR UPDATE ON exchange_reviews
          FOR EACH ROW EXECUTE FUNCTION update_user_rating_from_all_reviews();

      DROP TRIGGER IF EXISTS update_user_rating_on_cycle_review ON cycle_reviews;
      CREATE TRIGGER update_user_rating_on_cycle_review
          AFTER INSERT OR UPDATE ON cycle_reviews
          FOR EACH ROW EXECUTE FUNCTION update_user_rating_from_all_reviews();

      -- Backfill ratings for any users whose totals are stale
      WITH agg AS (
        SELECT reviewee_id, AVG(rating::DECIMAL) AS avg_rating, COUNT(*) AS total_count
        FROM (
          SELECT reviewee_id, rating FROM exchange_reviews
          UNION ALL
          SELECT reviewee_id, rating FROM cycle_reviews
        ) r
        GROUP BY reviewee_id
      )
      UPDATE users u
      SET total_rating = agg.avg_rating, rating_count = agg.total_count
      FROM agg
      WHERE u.id = agg.reviewee_id
        AND (u.total_rating IS DISTINCT FROM agg.avg_rating
             OR u.rating_count IS DISTINCT FROM agg.total_count);
    `,
  },
  {
    // Add skill-specific rating columns and triggers to support per-skill ratings
    // Skill cards show their own rating; instructor overall rating is average of all their skills
    name: 'skill_specific_ratings_columns_and_triggers',
    sql: `
      -- Add rating columns to skills table
      ALTER TABLE skills
        ADD COLUMN IF NOT EXISTS rating DECIMAL(3,2) DEFAULT 0.00 CHECK (rating >= 0 AND rating <= 5),
      ADD COLUMN IF NOT EXISTS rating_count INTEGER DEFAULT 0 CHECK (rating_count >= 0);

      -- Create index for efficient rating lookups
      CREATE INDEX IF NOT EXISTS idx_skills_rating ON skills(user_id, rating_count) WHERE rating_count > 0;

      -- Function to update skill-specific rating when a review is added
      CREATE OR REPLACE FUNCTION update_skill_rating_from_review()
      RETURNS TRIGGER AS $$
      DECLARE
        skill_record RECORD;
        avg_rating DECIMAL(3,2);
        review_count INTEGER;
        user_skill_avg DECIMAL(3,2);
        user_total_reviews INTEGER;
      BEGIN
        -- Find the skill that matches this review (by instructor/user and skill_title)
        SELECT s.id, s.user_id INTO skill_record
        FROM skills s
        WHERE s.user_id = NEW.reviewee_id
          AND LOWER(TRIM(s.title)) = LOWER(TRIM(NEW.skill_title))
        LIMIT 1;

        -- If matching skill found, update its rating
        IF skill_record.id IS NOT NULL THEN
          -- Calculate average rating for this specific skill
          SELECT
            COALESCE(AVG(rating::DECIMAL), 0),
            COUNT(*)
          INTO avg_rating, review_count
          FROM (
            SELECT rating FROM exchange_reviews 
            WHERE reviewee_id = NEW.reviewee_id 
              AND LOWER(TRIM(skill_title)) = LOWER(TRIM(NEW.skill_title))
            UNION ALL
            SELECT rating FROM cycle_reviews 
            WHERE reviewee_id = NEW.reviewee_id 
              AND LOWER(TRIM(skill_title)) = LOWER(TRIM(NEW.skill_title))
          ) skill_reviews;

          -- Update the skill's rating
          UPDATE skills
          SET rating = avg_rating,
              rating_count = review_count
          WHERE id = skill_record.id;
        END IF;

        -- Recalculate user's overall rating as average of all their skill ratings
        SELECT
          COALESCE(AVG(rating), 0),
          COALESCE(SUM(rating_count), 0)
        INTO user_skill_avg, user_total_reviews
        FROM skills
        WHERE user_id = NEW.reviewee_id
          AND rating_count > 0;

        -- Update user's overall rating
        UPDATE users
        SET total_rating = user_skill_avg,
            rating_count = user_total_reviews
        WHERE id = NEW.reviewee_id;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      -- Drop existing trigger if present to avoid conflicts
      DROP TRIGGER IF EXISTS update_skill_rating_on_exchange_review ON exchange_reviews;
      DROP TRIGGER IF EXISTS update_skill_rating_on_cycle_review ON cycle_reviews;

      -- Create triggers for both review tables
      CREATE TRIGGER update_skill_rating_on_exchange_review
        AFTER INSERT OR UPDATE ON exchange_reviews
        FOR EACH ROW EXECUTE FUNCTION update_skill_rating_from_review();

      CREATE TRIGGER update_skill_rating_on_cycle_review
        AFTER INSERT OR UPDATE ON cycle_reviews
        FOR EACH ROW EXECUTE FUNCTION update_skill_rating_from_review();

      -- Backfill skill ratings from existing reviews
      WITH skill_ratings AS (
        SELECT 
          s.id as skill_id,
          s.user_id,
          COALESCE(AVG(all_reviews.rating::DECIMAL), 0) as avg_rating,
          COUNT(all_reviews.rating) as review_count
        FROM skills s
        LEFT JOIN (
          SELECT reviewee_id, skill_title, rating FROM exchange_reviews
          UNION ALL
          SELECT reviewee_id, skill_title, rating FROM cycle_reviews
        ) all_reviews 
          ON s.user_id = all_reviews.reviewee_id 
          AND LOWER(TRIM(s.title)) = LOWER(TRIM(all_reviews.skill_title))
        WHERE all_reviews.rating IS NOT NULL
        GROUP BY s.id, s.user_id
      )
      UPDATE skills s
      SET rating = sr.avg_rating,
          rating_count = sr.review_count
      FROM skill_ratings sr
      WHERE s.id = sr.skill_id;

      -- Backfill user ratings from skill ratings
      WITH user_skill_avgs AS (
        SELECT 
          user_id,
          COALESCE(AVG(rating), 0) as avg_rating,
          COALESCE(SUM(rating_count), 0) as total_count
        FROM skills
        WHERE rating_count > 0
        GROUP BY user_id
      )
      UPDATE users u
      SET total_rating = usa.avg_rating,
          rating_count = usa.total_count
      FROM user_skill_avgs usa
      WHERE u.id = usa.user_id
        AND (u.total_rating IS DISTINCT FROM usa.avg_rating
             OR u.rating_count IS DISTINCT FROM usa.total_count);
    `,
  },
  {
    // escrow_credits was NUMERIC(6,2) while session payments (credit_share /
    // transactions.credits) are NUMERIC(6,3). Every release rounded the
    // remaining escrow to 2dp, so it drifted from the true balance
    // (e.g. 2.00 - 0.133 - 0.133 stored as 1.74 instead of 1.734) and admin
    // refunds/releases paid out the drifted figure. Widen to 3dp, then
    // recompute escrow for open exchanges from the ledger.
    name: 'escrow_credits_3dp_and_resync',
    sql: `
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
           WHERE table_name = 'exchange_requests'
             AND column_name = 'escrow_credits'
             AND numeric_scale < 3
        ) THEN
          ALTER TABLE exchange_requests ALTER COLUMN escrow_credits TYPE NUMERIC(6,3);
        END IF;
      END $$;

      UPDATE exchange_requests er
         SET escrow_credits = GREATEST(0, er.total_credits - COALESCE((
               SELECT SUM(t.credits) FROM transactions t
                WHERE t.exchange_request_id = er.id
                  AND t.transaction_type IN ('session_payment', 'admin_refund', 'admin_release')
             ), 0))
       WHERE er.status IN ('accepted', 'in_progress')
         AND er.escrow_credits IS DISTINCT FROM GREATEST(0, er.total_credits - COALESCE((
               SELECT SUM(t.credits) FROM transactions t
                WHERE t.exchange_request_id = er.id
                  AND t.transaction_type IN ('session_payment', 'admin_refund', 'admin_release')
             ), 0));
    `,
  },
  {
    // Teacher rewards: a Perk Shop where earned teaching credits buy learning
    // discounts, campus partner vouchers (coffee / bookstore) and event tickets.
    name: 'create_teacher_rewards_tables',
    sql: `
      CREATE TABLE IF NOT EXISTS partners (
        id SERIAL PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        partner_type VARCHAR(20) NOT NULL CHECK (partner_type IN ('coffee', 'bookstore')),
        campus VARCHAR(150),
        location VARCHAR(255),
        redemption_pin_hash VARCHAR(255) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS perk_offers (
        id SERIAL PRIMARY KEY,
        perk_type VARCHAR(30) NOT NULL CHECK (perk_type IN ('learning_discount', 'partner_voucher')),
        partner_id INTEGER REFERENCES partners(id) ON DELETE CASCADE,
        title VARCHAR(150) NOT NULL,
        description TEXT,
        credit_cost NUMERIC(6,2) NOT NULL CHECK (credit_cost > 0),
        discount_percent INTEGER CHECK (discount_percent IN (25, 50)),
        stock INTEGER CHECK (stock IS NULL OR stock >= 0),
        valid_days INTEGER NOT NULL DEFAULT 30 CHECK (valid_days > 0),
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        CHECK (
          (perk_type = 'learning_discount' AND discount_percent IS NOT NULL AND partner_id IS NULL) OR
          (perk_type = 'partner_voucher' AND partner_id IS NOT NULL AND discount_percent IS NULL)
        )
      );

      CREATE TABLE IF NOT EXISTS user_perks (
        id SERIAL PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        offer_id INTEGER NOT NULL REFERENCES perk_offers(id) ON DELETE RESTRICT,
        perk_type VARCHAR(30) NOT NULL,
        code VARCHAR(20) UNIQUE NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'available'
          CHECK (status IN ('available', 'reserved', 'used', 'redeemed', 'expired')),
        discount_percent INTEGER,
        exchange_request_id INTEGER REFERENCES exchange_requests(id) ON DELETE SET NULL,
        credits_paid NUMERIC(6,2) NOT NULL,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        redeemed_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_user_perks_user_status ON user_perks(user_id, status);

      CREATE TABLE IF NOT EXISTS events (
        id SERIAL PRIMARY KEY,
        title VARCHAR(200) NOT NULL,
        description TEXT,
        event_type VARCHAR(20) NOT NULL CHECK (event_type IN ('workshop', 'meetup', 'talk')),
        starts_at TIMESTAMP WITH TIME ZONE NOT NULL,
        location VARCHAR(255) NOT NULL,
        capacity INTEGER NOT NULL CHECK (capacity > 0),
        credit_cost NUMERIC(6,2) NOT NULL CHECK (credit_cost > 0),
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS event_registrations (
        id SERIAL PRIMARY KEY,
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ticket_code VARCHAR(20) UNIQUE NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'registered'
          CHECK (status IN ('registered', 'attended', 'cancelled')),
        credits_paid NUMERIC(6,2) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        checked_in_at TIMESTAMP WITH TIME ZONE
      );
      CREATE INDEX IF NOT EXISTS idx_event_registrations_event ON event_registrations(event_id, status);
      -- One live ticket per user per event (a cancelled ticket can be re-bought)
      CREATE UNIQUE INDEX IF NOT EXISTS uniq_event_registration_live
        ON event_registrations(event_id, user_id) WHERE status <> 'cancelled';

      ALTER TABLE exchange_requests
        ADD COLUMN IF NOT EXISTS discount_perk_id INTEGER REFERENCES user_perks(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS discount_credits NUMERIC(6,3) NOT NULL DEFAULT 0;
    `,
  },
  {
    // Partner logos and event banners for the Perk Shop (compressed data URLs,
    // served through /api/perks/images with long-lived caching).
    name: 'add_reward_images',
    sql: `
      ALTER TABLE partners
        ADD COLUMN IF NOT EXISTS logo_image TEXT,
        ADD COLUMN IF NOT EXISTS image_updated_at TIMESTAMP WITH TIME ZONE;
      ALTER TABLE events
        ADD COLUMN IF NOT EXISTS banner_image TEXT,
        ADD COLUMN IF NOT EXISTS image_updated_at TIMESTAMP WITH TIME ZONE;
    `,
  },
  {
    // Semantic skill matching. Vectors live as JSONB rather than pgvector: at
    // single-university scale an in-memory cosine pass is sub-millisecond, and
    // this avoids depending on a database extension the host may not provide.
    // Cache rows are keyed by the hash of normalised text, so a phrase is
    // embedded once ever; `model` is part of every read so switching models
    // cannot silently compare vectors of different dimensions.
    name: 'create_embedding_cache',
    sql: `
      CREATE TABLE IF NOT EXISTS embedding_cache (
        text_hash  TEXT PRIMARY KEY,
        normalized TEXT NOT NULL,
        vector     JSONB NOT NULL,
        dims       INTEGER NOT NULL,
        model      VARCHAR(64) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_embedding_cache_model ON embedding_cache(model);

      ALTER TABLE skills
        ADD COLUMN IF NOT EXISTS embedding_hash TEXT,
        ADD COLUMN IF NOT EXISTS embedding_updated_at TIMESTAMP WITH TIME ZONE;
    `,
  },
  {
    name: 'remove_learning_discounts_from_perk_shop',
    sql: `
      UPDATE exchange_requests
         SET discount_perk_id = NULL,
             discount_credits = 0
       WHERE discount_perk_id IS NOT NULL;

      DELETE FROM user_perks
       WHERE perk_type = 'learning_discount';

      DELETE FROM perk_offers
       WHERE perk_type = 'learning_discount';
    `,
  },
];

async function runStartupMigrations() {
  const { rows } = await query(`
    SELECT
      to_regclass('public.users') AS users_table,
      EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_type = 'BASE TABLE'
      ) AS has_tables
  `);

  if (!rows[0].users_table) {
    if (rows[0].has_tables) {
      throw new Error(
        'Database has tables but no public.users table; refusing to apply the base schema.'
      );
    }

    const schemaPath = path.resolve(__dirname, '../../database/schema.sql');
    const schema = fs.readFileSync(schemaPath, 'utf8');
    console.log('Empty database detected; applying database/schema.sql');
    await query(schema);
  }

  for (const m of migrations) {
    try {
      await query(m.sql);
      console.log(`✓ migration applied: ${m.name}`);
    } catch (err) {
      console.error(`✗ migration failed: ${m.name}:`, err.message);
      throw err;
    }
  }
}

module.exports = { runStartupMigrations };
