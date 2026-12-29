/**
 * One-off diagnostic for the Learning Companion's semantic search.
 *
 * Prints every skill row in the database, then the real cosine score of the
 * query against each published offer, so a "No close matches yet" result can be
 * explained by data (no offer row / wrong skill_type) or by score (below
 * EMBED_MATCH_THRESHOLD) instead of guessed at.
 *
 * Usage:  node scripts/diagnoseMatch.js "build mobile applications" "build mobile applications"
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { query } = require('../config/database');
const EmbeddingService = require('../services/EmbeddingService');

const SKILL = process.argv[2] || 'build mobile applications';
const GOAL = process.argv[3] || 'build mobile applications';
const queryText = [SKILL, GOAL].filter(Boolean).join('. ');

(async () => {
  const rows = await query(
    `SELECT s.id, s.title, s.description, s.category, s.skill_type, s.is_active,
            s.user_id, u.first_name, u.last_name
       FROM skills s
       JOIN users u ON u.id = s.user_id
      ORDER BY s.created_at DESC`
  );

  const enabled = await EmbeddingService.isEnabled();
  const threshold = EmbeddingService.threshold();
  console.log(`query      : "${queryText}"`);
  console.log(`enabled    : ${enabled}`);
  console.log(`threshold  : ${threshold}`);
  console.log(`skill rows : ${rows.rows.length}`);

  console.log('\nall skill rows:');
  for (const r of rows.rows) {
    console.log(
      `  type=${(r.skill_type || 'offer').padEnd(5)} active=${String(r.is_active).padEnd(5)} ` +
      `cat=${String(r.category || '-').padEnd(12)} "${r.title}" — ${r.first_name} ${r.last_name}`
    );
  }

  const offers = rows.rows.filter(
    (r) => r.is_active === true && (r.skill_type || 'offer') === 'offer'
  );
  console.log(`\nrecommendable offers (is_active AND skill_type=offer): ${offers.length}`);

  if (!enabled || offers.length === 0) {
    console.log('nothing to score — either embeddings are off or no offer rows exist');
    process.exit(0);
  }

  const cardTexts = offers.map((r) => EmbeddingService.cardText(r));
  const vectors = await EmbeddingService.getEmbeddings([queryText, ...cardTexts]);
  const queryVector = vectors.get(EmbeddingService.hash(queryText));

  console.log('\ncosine scores (highest first):');
  offers
    .map((r, i) => ({
      title: r.title,
      text: cardTexts[i],
      score: EmbeddingService.cosine(queryVector, vectors.get(EmbeddingService.hash(cardTexts[i]))),
    }))
    .sort((a, b) => b.score - a.score)
    .forEach(({ title, text, score }) => {
      const verdict = score >= threshold ? 'PASS' : 'below';
      console.log(`  ${score.toFixed(4)}  ${verdict.padEnd(5)}  ${title}`);
      console.log(`            embedded as: "${text}"`);
    });

  process.exit(0);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
