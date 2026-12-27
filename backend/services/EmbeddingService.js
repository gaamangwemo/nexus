const crypto = require('crypto');
const axios = require('axios');
const { query } = require('../config/database');

/**
 * Semantic skill matching.
 *
 * Skill titles are short, human-written, and inconsistent: "build a mobile app"
 * and "Flutter development" share no word of length >= 4, so the previous
 * substring/token matcher could never connect them. That is why the old
 * LearningCompanion page carried a hand-written synonym dictionary — it was a
 * manual patch for a semantic problem.
 *
 * This service embeds text with an OpenAI-compatible embeddings endpoint and
 * compares vectors by cosine similarity.
 *
 * Design notes:
 *  - Vectors are stored in Postgres as JSONB, not pgvector. At this scale (a
 *    single university: a few hundred skill cards, a few hundred distinct
 *    interest phrases) a full in-memory cosine pass is sub-millisecond, and it
 *    avoids depending on a database extension being available on the host. Past
 *    roughly 100k rows this trade-off flips and pgvector becomes the right call.
 *  - Every text is cached by the SHA-256 of its normalised form, so a phrase is
 *    only ever embedded once. That is what makes a 5-minute graph rebuild cost
 *    one batched request instead of hundreds.
 *  - Vectors are normalised to unit length on write, so cosine is a bare dot
 *    product.
 *  - Cache rows are filtered by model. Different models produce different
 *    dimensions, and comparing across them returns silent nonsense rather than
 *    an error.
 */

// Any OpenAI-compatible embeddings provider works. OpenRouter is the default
// because its keys are self-serve; the Oxlo gateway is a drop-in alternative.
const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_MODEL = 'openai/text-embedding-3-small';
// Tuned for text-embedding-3-small; re-evaluate if the model or corpus changes.
const DEFAULT_THRESHOLD = 0.35;

// The provider charges per request rather than per token, so packing a batch
// costs nothing extra. Keep well under the documented per-request input limit.
const BATCH_SIZE = 96;

// In-process memo so the cron's per-user/per-skill loop does not hit the DB for
// the same phrase thousands of times. Bounded to keep memory predictable.
const MEMO_LIMIT = 5000;

let embedderOverride = null;
let tableReady = null;
const memo = new Map();

/** Provider key. EMBED_API_KEY wins; OXLO_API_KEY still works for older setups. */
function apiKey() {
  return process.env.EMBED_API_KEY || process.env.OXLO_API_KEY || '';
}

function modelName() {
  return process.env.EMBED_MODEL || process.env.OXLO_EMBED_MODEL || DEFAULT_MODEL;
}

function baseUrl() {
  const configured = process.env.EMBED_BASE_URL || process.env.OXLO_BASE_URL || DEFAULT_BASE_URL;
  return configured.replace(/\/+$/, '');
}

function threshold() {
  const configured = Number(process.env.EMBED_MATCH_THRESHOLD);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_THRESHOLD;
}

/** Lowercase, drop punctuation, collapse whitespace. The cache key's input. */
function normalize(text) {
  if (typeof text !== 'string') return '';
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hash(text) {
  return crypto.createHash('sha256').update(normalize(text)).digest('hex');
}

/** Scale to unit length so cosine similarity is a plain dot product. */
function toUnit(values) {
  const vector = values instanceof Float32Array ? values : Float32Array.from(values);
  let sumSquares = 0;
  for (let i = 0; i < vector.length; i += 1) sumSquares += vector[i] * vector[i];
  const magnitude = Math.sqrt(sumSquares);
  if (!magnitude) return vector;
  for (let i = 0; i < vector.length; i += 1) vector[i] /= magnitude;
  return vector;
}

/**
 * Cosine similarity of two unit vectors. Returns 0 for a length mismatch so a
 * stale cache row from another model degrades to "no match" instead of a crash
 * or a bogus high score.
 */
function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

/**
 * Map a cosine score onto the vocabulary scoreCandidate already understands, so
 * the scoring model (35 / 22 / 12 points) needs no change.
 */
function band(score) {
  if (score >= 0.88) return 'exact';
  if (score >= 0.72) return 'substring';
  return 'token';
}

function memoSet(key, value) {
  if (memo.size >= MEMO_LIMIT) {
    const oldest = memo.keys().next().value;
    memo.delete(oldest);
  }
  memo.set(key, value);
}

/**
 * Verify the cache table exists once. The startup migration runner logs and
 * continues on failure, so a missing table would otherwise surface as a thrown
 * error inside every matching call.
 */
async function ensureTable() {
  if (tableReady !== null) return tableReady;
  try {
    const result = await query(`SELECT to_regclass('public.embedding_cache') AS table_name`);
    tableReady = Boolean(result.rows[0] && result.rows[0].table_name);
  } catch (err) {
    tableReady = false;
  }
  if (!tableReady) {
    console.warn('EmbeddingService: embedding_cache table missing — semantic matching disabled');
  }
  return tableReady;
}

/** True when semantic matching can be used; false means callers must fall back. */
async function isEnabled() {
  if (embedderOverride) return true;
  if (!apiKey()) return false;
  return ensureTable();
}

async function callProvider(texts) {
  if (embedderOverride) {
    return texts.map((text) => embedderOverride(text));
  }

  let response;
  try {
    response = await axios.post(
      `${baseUrl()}/embeddings`,
      { model: modelName(), input: texts },
      {
        headers: {
          Authorization: `Bearer ${apiKey()}`,
          'Content-Type': 'application/json',
        },
        timeout: 20000,
      }
    );
  } catch (error) {
    // A bad key or a model id the provider does not serve are the two failures
    // a first run actually hits, and axios reports both as "Request failed with
    // status code 4xx", which says nothing actionable.
    const status = error.response && error.response.status;
    const body = error.response && error.response.data;
    const raw =
      (body && body.error && (body.error.message || body.error)) ||
      (body && body.message) ||
      error.message;
    const detail = typeof raw === 'string' ? raw : JSON.stringify(raw);

    if (status === 401 || status === 403) {
      throw new Error(`Embedding provider rejected the API key (HTTP ${status}): ${detail}`);
    }
    if (status === 404) {
      throw new Error(`Model "${modelName()}" is not served at ${baseUrl()} (HTTP 404): ${detail}`);
    }
    throw new Error(`Embedding request failed${status ? ` (HTTP ${status})` : ''}: ${detail}`);
  }

  const data = response.data && Array.isArray(response.data.data) ? response.data.data : null;
  if (!data || data.length !== texts.length) {
    throw new Error('Embedding provider returned an unexpected payload');
  }

  // The API documents an `index` per item; do not assume ordering.
  const ordered = [...data].sort((a, b) => (a.index || 0) - (b.index || 0));
  return ordered.map((item) => item.embedding);
}

/**
 * Resolve vectors for a list of texts.
 * @returns {Promise<Map<string, Float32Array>>} keyed by hash(normalize(text))
 */
async function getEmbeddings(texts) {
  const wanted = new Map(); // hash -> normalised text
  for (const text of texts) {
    const normalised = normalize(text);
    if (normalised) wanted.set(hash(normalised), normalised);
  }

  const resolved = new Map();
  if (wanted.size === 0) return resolved;

  // Tests and offline runs: compute directly, bypass cache and memo so suites
  // stay hermetic and never write fake vectors into the database.
  if (embedderOverride) {
    const hashes = [...wanted.keys()];
    const vectors = await callProvider(hashes.map((key) => wanted.get(key)));
    hashes.forEach((key, index) => resolved.set(key, toUnit(vectors[index])));
    return resolved;
  }

  for (const key of wanted.keys()) {
    if (memo.has(key)) resolved.set(key, memo.get(key));
  }

  const uncached = [...wanted.keys()].filter((key) => !resolved.has(key));
  if (uncached.length === 0) return resolved;

  const model = modelName();
  const cachedRows = await query(
    `SELECT text_hash, vector FROM embedding_cache
      WHERE model = $1 AND text_hash = ANY($2::text[])`,
    [model, uncached]
  );
  for (const row of cachedRows.rows) {
    const vector = toUnit(row.vector);
    resolved.set(row.text_hash, vector);
    memoSet(row.text_hash, vector);
  }

  const missing = uncached.filter((key) => !resolved.has(key));
  for (let offset = 0; offset < missing.length; offset += BATCH_SIZE) {
    const batch = missing.slice(offset, offset + BATCH_SIZE);
    const vectors = await callProvider(batch.map((key) => wanted.get(key)));

    for (let i = 0; i < batch.length; i += 1) {
      const key = batch[i];
      const vector = toUnit(vectors[i]);
      resolved.set(key, vector);
      memoSet(key, vector);

      // A failed cache write must not break matching — the vector is already
      // resolved and held in the memo, so this is only an optimisation loss.
      try {
        await query(
          `INSERT INTO embedding_cache (text_hash, normalized, vector, dims, model)
           VALUES ($1, $2, $3::jsonb, $4, $5)
           ON CONFLICT (text_hash) DO NOTHING`,
          [key, wanted.get(key), JSON.stringify(Array.from(vector)), vector.length, model]
        );
      } catch (err) {
        console.error('EmbeddingService: failed to cache vector:', err.message);
      }
    }
  }

  return resolved;
}

/** Convenience for two-text comparisons (used by cycle validation). */
async function similarity(textA, textB) {
  const vectors = await getEmbeddings([textA, textB]);
  return cosine(vectors.get(hash(textA)), vectors.get(hash(textB)));
}

/** Vector for one text, or null when it cannot be resolved. */
async function vectorFor(text) {
  const vectors = await getEmbeddings([text]);
  return vectors.get(hash(text)) || null;
}

/**
 * The text we actually embed for a skill card.
 *
 * Accepts both the plain column names and the `skill_title` / `skill_description`
 * aliases used by the retrieval query — an alias mismatch here silently embeds
 * an empty string and matches nothing.
 *
 * The category leads deliberately. Cards are specific ("React.js Fundamentals")
 * while learners often ask at the level of the category ("programming"), and
 * without the category in the embedded text that query had nothing to match:
 * measured 0.308 against the right card, under the threshold. With it, 0.352.
 * Every caller must therefore SELECT the category, or the same card silently
 * gets two different vectors depending on which code path embedded it.
 */
function cardText(card) {
  if (!card) return '';
  const category = card.category || '';
  const title = card.title || card.skill_title || '';
  const description = card.description || card.skill_description || '';
  return [category, title, description].filter(Boolean).join('. ');
}

// ── Test hooks ───────────────────────────────────────────────────────────────
// Suites inject a deterministic embedder so they never make a network call.

function __setEmbedderForTests(fn) {
  embedderOverride = typeof fn === 'function' ? fn : null;
  memo.clear();
}

function __resetForTests() {
  embedderOverride = null;
  tableReady = null;
  memo.clear();
}

module.exports = {
  normalize,
  hash,
  cosine,
  band,
  threshold,
  apiKey,
  baseUrl,
  isEnabled,
  getEmbeddings,
  similarity,
  vectorFor,
  cardText,
  modelName,
  ensureTable,
  __setEmbedderForTests,
  __resetForTests,
};
