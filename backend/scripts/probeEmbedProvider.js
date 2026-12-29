/**
 * One-off probe: does the configured embeddings provider accept our key/model?
 * Prints the raw provider response (never the key) so a silent
 * "Embedding request failed:" can be diagnosed.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const axios = require('axios');

const baseUrl = (process.env.EMBED_BASE_URL || process.env.OXLO_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
const model = process.env.EMBED_MODEL || process.env.OXLO_EMBED_MODEL || 'openai/text-embedding-3-small';
const key = process.env.EMBED_API_KEY || process.env.OXLO_API_KEY || '';

console.log(`baseUrl : ${baseUrl}`);
console.log(`model   : ${model}`);
console.log(`key     : ${key ? key.slice(0, 8) + '… (' + key.length + ' chars)' : 'MISSING'}`);

(async () => {
  try {
    const res = await axios.post(
      `${baseUrl}/embeddings`,
      { model, input: ['build mobile applications'] },
      { headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, timeout: 30000 }
    );
    const data = res.data && res.data.data;
    console.log(`status  : ${res.status}`);
    console.log(`items   : ${Array.isArray(data) ? data.length : 'not an array'}`);
    if (Array.isArray(data) && data[0]) console.log(`dims    : ${data[0].embedding.length}`);
  } catch (err) {
    console.log(`FAILED  : ${err.code || '(no code)'} | message="${err.message}"`);
    if (err.response) {
      console.log(`http    : ${err.response.status}`);
      console.log(`body    : ${JSON.stringify(err.response.data).slice(0, 800)}`);
    }
    if (err.cause) console.log(`cause   : ${err.cause.code || err.cause.message}`);
  }
  process.exit(0);
})();
