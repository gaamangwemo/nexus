const { query } = require('../config/database');
const EmbeddingService = require('./EmbeddingService');

// Use rating as a secondary signal and damp sparse reviews with three 3.5-star priors.
const RATING_PRIOR = 3.5;
const RATING_PRIOR_WEIGHT = 3;
const SEMANTIC_WEIGHT = 0.9;
const RATING_WEIGHT = 0.1;

function bayesianRating(row) {
  const count = Math.max(0, Number(row.rating_count) || 0);
  const rating = Math.min(5, Math.max(0, Number(row.rating) || 0));
  return (rating * count + RATING_PRIOR * RATING_PRIOR_WEIGHT) / (count + RATING_PRIOR_WEIGHT);
}

// Graph cache
let cachedGraph = null;
let cacheTimestamp = null;
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// Minimal graph-like utilities for matching
const GraphService = {
  // Find instructors for a skill. Semantic (embedding) matching is tried first;
  // the text matcher below remains as a fallback, so a missing API key or a
  // provider outage degrades ranking quality instead of breaking matching.
  findTeachersForSkill: async (skillName, excludeUserId, limit = 25) => {
    if (await EmbeddingService.isEnabled()) {
      try {
        return await findTeachersForSkillSemantic(skillName, excludeUserId, limit);
      } catch (err) {
        console.error('GraphService: semantic matching failed, falling back to text:', err.message);
      }
    }
    return GraphService.findTeachersForSkillText(skillName, excludeUserId, limit);
  },

  // Find instructors offering a given skill — only via published skill cards in the 'skills' table.
  // Matches against users.skills_possessing have been intentionally removed: those entries are not
  // real offerings (no credits, duration, or skill_id) and contacting them produces "ghost" matches
  // that cannot be booked. Instructors must publish a skill card to be matchable.
  //
  // This is the text fallback used when embeddings are unavailable.
  findTeachersForSkillText: async (skillName, excludeUserId, limit = 25) => {
    // Match a learner's interest against published skill cards using either:
    //   1. substring overlap in either direction (e.g. "Python" <-> "Python for Data Analysis"), OR
    //   2. shared meaningful word tokens of length >= 4 (e.g. "business skills" <-> "Business plan writing").
    // The token branch fixes the case where the interest phrase is broader than any single
    // skill-card title and pure LIKE fails. Length >= 4 filters out generic glue words
    // ("and", "for", "the", "with") while still matching domain words like "data", "java", "math".
    const fromSkillsSql = `
      SELECT 
        u.id AS user_id,
        u.first_name,
        u.last_name,
        u.email,
        u.total_rating,
        u.rating_count,
        s.id AS skill_id,
        s.title AS skill_title,
        s.credits_required,
        s.duration_per_week,
        s.created_at
        ,CASE
          WHEN TRIM(LOWER(s.title)) = TRIM(LOWER($1)) THEN 'exact'
          WHEN TRIM(LOWER(s.title)) LIKE '%' || TRIM(LOWER($1)) || '%'
            OR TRIM(LOWER($1)) LIKE '%' || TRIM(LOWER(s.title)) || '%' THEN 'substring'
          ELSE 'token'
        END AS match_quality
      FROM skills s
      JOIN users u ON u.id = s.user_id
      WHERE s.is_active = TRUE
        AND u.id <> $2
        AND (
          TRIM(LOWER(s.title)) LIKE '%' || TRIM(LOWER($1)) || '%'
          OR TRIM(LOWER($1)) LIKE '%' || TRIM(LOWER(s.title)) || '%'
          OR EXISTS (
            SELECT 1
            FROM regexp_split_to_table(LOWER(s.title), '[^a-z0-9]+') AS title_tok(tok)
            WHERE LENGTH(title_tok.tok) >= 4
              AND title_tok.tok = ANY (
                ARRAY(
                  SELECT tok
                  FROM regexp_split_to_table(LOWER($1), '[^a-z0-9]+') AS interest_tok(tok)
                  WHERE LENGTH(tok) >= 4
                )
              )
          )
        )
      ORDER BY s.created_at DESC
      LIMIT $3
    `;
    const aRes = await query(fromSkillsSql, [skillName, excludeUserId, limit]);
    const rows = aRes.rows.map((r) => {
      const { hours, period } = parseDuration(r.duration_per_week);
      return {
        ...r,
        time_commitment_hours: hours,
        time_commitment_period: period,
      };
    });

    // Deduplicate by user_id (a teacher may have multiple matching skill cards — keep the most recent)
    const map = new Map();
    rows.forEach((row) => {
      if (!map.has(row.user_id)) {
        map.set(row.user_id, row);
      }
    });

    return Array.from(map.values());
  },

  // Rank published skill cards against a free-text query, for the learner-facing
  // "find a peer" page. That page previously ranked client-side against a
  // hardcoded synonym dictionary, which is exactly the gap embeddings close.
  //
  // Returns { semantic, results, ownMatch }. When embeddings are unavailable it
  // degrades to the best-rated recent offers with similarity = null, so the page
  // still works.
  //
  // The learner's own offers are fetched too even though they are never
  // recommended: they are the legitimate reason a search finds nothing, and
  // without them the page can only say "no matches" while the learner is looking
  // at their own relevant card in Browse. ownMatch reports that case.
  searchSkillCards: async (queryText, excludeUserId, limit = 6) => {
    const result = await query(
      `SELECT s.id, s.title, s.description, s.category, s.credits_required,
              s.duration_per_week, s.rating, s.rating_count,
              u.id AS user_id, u.first_name, u.last_name, u.profile_picture_url
         FROM skills s
         JOIN users u ON u.id = s.user_id
        WHERE s.is_active = TRUE
          AND COALESCE(s.skill_type, 'offer') = 'offer'
        ORDER BY s.created_at DESC
        LIMIT 500`
    );

    const isOwn = (row) => row.user_id === excludeUserId;

    const mapRow = (row, similarity) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      category: row.category,
      creditsRequired: Number(row.credits_required || 0),
      durationPerWeek: row.duration_per_week || null,
      rating: Number(row.rating || 0),
      ratingCount: Number(row.rating_count || 0),
      ownerId: row.user_id,
      ownerName: `${row.first_name || ''} ${row.last_name || ''}`.trim(),
      ownerPicture: row.profile_picture_url || null,
      similarity: similarity === null ? null : Math.round(similarity * 100),
    });

    if (result.rows.length === 0) return { semantic: false, results: [], ownMatch: null };

    if (!(await EmbeddingService.isEnabled())) {
      return {
        semantic: false,
        results: result.rows.filter((row) => !isOwn(row)).slice(0, limit).map((row) => mapRow(row, null)),
        ownMatch: null,
      };
    }

    const cardTexts = result.rows.map((row) => EmbeddingService.cardText(row));
    const vectors = await EmbeddingService.getEmbeddings([queryText, ...cardTexts]);
    const queryVector = vectors.get(EmbeddingService.hash(queryText));
    if (!queryVector) return { semantic: false, results: [], ownMatch: null };

    const minimum = EmbeddingService.threshold();
    const entries = result.rows.map((row, index) => ({
      row,
      score: EmbeddingService.cosine(queryVector, vectors.get(EmbeddingService.hash(cardTexts[index]))),
    }));

    const scored = entries
      .filter((entry) => !isOwn(entry.row) && entry.score >= minimum)
      .map((entry) => ({
        ...entry,
        recommendationScore:
          entry.score * SEMANTIC_WEIGHT +
          (bayesianRating(entry.row) / 5) * RATING_WEIGHT,
      }))
      .sort((a, b) => b.recommendationScore - a.recommendationScore || b.score - a.score)
      .slice(0, limit)
      .map(({ row, score }) => mapRow(row, score));

    const ownBest = entries
      .filter((entry) => isOwn(entry.row) && entry.score >= minimum)
      .sort((a, b) => b.score - a.score)[0];

    // A search that finds nothing is otherwise indistinguishable from a broken
    // one, so leave the scores in the log for whoever reads Render's output.
    if (scored.length === 0) {
      console.log(
        'searchSkillCards: nothing cleared the threshold',
        JSON.stringify({
          queryText,
          threshold: minimum,
          top: entries
            .map((entry) => ({
              title: entry.row.title,
              own: isOwn(entry.row),
              score: Number(entry.score.toFixed(3)),
            }))
            .sort((a, b) => b.score - a.score)
            .slice(0, 5),
        })
      );
    }

    return {
      semantic: true,
      results: scored,
      ownMatch: ownBest
        ? { title: ownBest.row.title, similarity: Math.round(ownBest.score * 100) }
        : null,
    };
  },

  // Build the skill graph. Semantic edges are tried first; the text-based graph
  // below remains as the fallback. Both return the same adjacency-list shape, so
  // findAllCycles and the DFS are untouched either way.
  buildSkillGraph: async (forceRefresh = false) => {
    if (!forceRefresh && cachedGraph && Date.now() - cacheTimestamp < CACHE_TTL) {
      return cachedGraph;
    }

    let graph = null;
    if (await EmbeddingService.isEnabled()) {
      try {
        graph = await buildSkillGraphSemantic();
      } catch (err) {
        console.error('GraphService: semantic graph build failed, falling back to text:', err.message);
      }
    }

    if (!graph) {
      return GraphService.buildSkillGraphText(forceRefresh);
    }

    cachedGraph = graph;
    cacheTimestamp = Date.now();
    return graph;
  },

  // Text-based graph (fallback)
  // Build directed skill exchange graph
  // Returns adjacency list: { userId: [{ toUser, skill, wantSkill }] }
  //
  // Edges are sourced from published skill cards (skills table) as the offer side and the
  // learner's skills_interested_in array as the want side. We deliberately do NOT use
  // users.skills_possessing on the offer side: those entries have no credits, duration, or
  // skill_id and cannot anchor a real session, mirroring the async fix.
  //
  // Matching is fuzzy in either direction (substring + shared word tokens of length >= 4)
  // so e.g. an interest "Python" closes a cycle through a card titled "Python for Data
  // Analysis", and "business skills" closes through "Business plan writing".
  buildSkillGraphText: async (forceRefresh = false) => {
    // Return cached graph if still valid
    if (!forceRefresh && cachedGraph && Date.now() - cacheTimestamp < CACHE_TTL) {
      return cachedGraph;
    }
    
    const { query } = require('../config/database');
    // Exclude users who are already in an active sync exchange (one-at-a-time constraint)
    const sql = `
      SELECT DISTINCT
        u1.id AS from_user,
        u2.id AS to_user,
        s.title AS offer_skill,
        s.title AS want_skill
      FROM skills s
      JOIN users u1 ON u1.id = s.user_id
      CROSS JOIN users u2
      CROSS JOIN unnest(u2.skills_interested_in) s2(skill)
      WHERE u1.id <> u2.id
        AND s.is_active = TRUE
        AND u1.is_active = TRUE
        AND u2.is_active = TRUE
        AND u1.active_sync_exchange_id IS NULL
        AND u2.active_sync_exchange_id IS NULL
        AND (
          TRIM(LOWER(s.title)) LIKE '%' || TRIM(LOWER(s2.skill)) || '%'
          OR TRIM(LOWER(s2.skill)) LIKE '%' || TRIM(LOWER(s.title)) || '%'
          OR EXISTS (
            SELECT 1
            FROM regexp_split_to_table(LOWER(s.title), '[^a-z0-9]+') AS title_tok(tok)
            WHERE LENGTH(title_tok.tok) >= 4
              AND title_tok.tok = ANY (
                ARRAY(
                  SELECT tok
                  FROM regexp_split_to_table(LOWER(s2.skill), '[^a-z0-9]+') AS interest_tok(tok)
                  WHERE LENGTH(tok) >= 4
                )
              )
          )
        )
    `;
    const result = await query(sql, []);
    
    const graph = {};
    result.rows.forEach(row => {
      if (!graph[row.from_user]) graph[row.from_user] = [];
      graph[row.from_user].push({
        toUser: row.to_user,
        skill: row.offer_skill,
        wantSkill: row.want_skill
      });
    });
    
    // Cache the graph
    cachedGraph = graph;
    cacheTimestamp = Date.now();
    
    return graph;
  },

  // Find all cycles of length 2 to maxLength
  findAllCycles: async (maxLength = 3, maxResults = 100) => {
    const graph = await GraphService.buildSkillGraph();
    const allCycles = [];
    const visited = new Set();
    
    // Try starting from each node
    for (const startNode of Object.keys(graph)) {
      // Stop if we have enough results
      if (allCycles.length >= maxResults) break;
      
      const cycles = detectCyclesFromNode(graph, startNode, maxLength);
      cycles.forEach(cycle => {
        // Stop if we have enough results
        if (allCycles.length >= maxResults) return;
        
        // Normalize cycle to avoid duplicates (start from smallest userId)
        const normalized = normalizeCycle(cycle);
        const key = normalized.join('-');
        if (!visited.has(key)) {
          visited.add(key);
          allCycles.push(cycle);
        }
      });
    }
    
    return allCycles;
  },

  // Validate that a cycle is still valid (all users active, skills still match)
  validateCycle: async (cycle) => {
    const { query } = require('../config/database');
    
    // Check all users are active
    const userIds = cycle.map(node => node.userId);
    const userCheck = await query(
      `SELECT id FROM users WHERE id = ANY($1) AND is_active = TRUE`,
      [userIds]
    );
    if (userCheck.rows.length !== userIds.length) return false;
    
    // Check each edge still exists. Mirrors buildSkillGraph: the "from" user must still
    // have an active skill card whose title equals the cycle's recorded offer (a teacher
    // committed to that specific card), and the "to" user must still have an interest
    // that matches it under the same fuzzy rules (substring or shared token >= 4).
    // Semantic path: batch-load cards and interests once, then compare in
    // memory. This must agree with buildSkillGraph — a validator stricter than
    // the graph builder silently discards cycles between detection and
    // persistence.
    const semantic = await EmbeddingService.isEnabled();
    let cardsByUser = null;
    let interestsByUser = null;

    if (semantic) {
      const cardRows = await query(
        `SELECT user_id, title, description, category FROM skills
          WHERE user_id = ANY($1::uuid[]) AND is_active = TRUE`,
        [userIds]
      );
      cardsByUser = new Map();
      for (const row of cardRows.rows) {
        const list = cardsByUser.get(row.user_id) || [];
        list.push(row);
        cardsByUser.set(row.user_id, list);
      }

      const interestRows = await query(
        `SELECT u.id AS user_id, i.skill
           FROM users u CROSS JOIN LATERAL unnest(u.skills_interested_in) AS i(skill)
          WHERE u.id = ANY($1::uuid[])`,
        [userIds]
      );
      interestsByUser = new Map();
      for (const row of interestRows.rows) {
        const list = interestsByUser.get(row.user_id) || [];
        list.push(row.skill);
        interestsByUser.set(row.user_id, list);
      }
    }

    for (let i = 0; i < cycle.length; i++) {
      const from = cycle[i];
      const to = cycle[(i + 1) % cycle.length];

      if (semantic) {
        // The teacher committed to a specific card, so the title must still
        // exist; only how the learner's interest connects is relaxed.
        const card = (cardsByUser.get(from.userId) || []).find(
          (candidate) => EmbeddingService.normalize(candidate.title) === EmbeddingService.normalize(from.skill)
        );
        if (!card) return false;

        const interests = interestsByUser.get(to.userId) || [];
        const cardText = EmbeddingService.cardText(card);
        const vectors = await EmbeddingService.getEmbeddings([cardText, ...interests]);
        const cardVector = vectors.get(EmbeddingService.hash(cardText));
        const minimum = EmbeddingService.threshold();

        // Accept either signal. The semantic match is the point, but keeping the
        // text rule means an exact-title cycle can never regress.
        const matched = interests.some((interest) => {
          if (fuzzyTextMatch(card.title, interest)) return true;
          return EmbeddingService.cosine(cardVector, vectors.get(EmbeddingService.hash(interest))) >= minimum;
        });
        if (!matched) return false;
        continue;
      }

      const edgeCheck = await query(
        `SELECT 1
         FROM skills s
         JOIN users u2 ON u2.id = $2
         WHERE s.user_id = $1
           AND s.is_active = TRUE
           AND TRIM(LOWER(s.title)) = TRIM(LOWER($3))
           AND EXISTS (
             SELECT 1 FROM unnest(u2.skills_interested_in) i(skill)
             WHERE TRIM(LOWER(i.skill)) LIKE '%' || TRIM(LOWER(s.title)) || '%'
                OR TRIM(LOWER(s.title)) LIKE '%' || TRIM(LOWER(i.skill)) || '%'
                OR EXISTS (
                  SELECT 1
                  FROM regexp_split_to_table(LOWER(s.title), '[^a-z0-9]+') AS t1(tok)
                  WHERE LENGTH(t1.tok) >= 4
                    AND t1.tok = ANY (
                      ARRAY(
                        SELECT tok
                        FROM regexp_split_to_table(LOWER(i.skill), '[^a-z0-9]+') AS t2(tok)
                        WHERE LENGTH(tok) >= 4
                      )
                    )
                )
           )
         LIMIT 1`,
        [from.userId, to.userId, from.skill]
      );
      if (edgeCheck.rows.length === 0) return false;
    }
    
    return true;
  },

  // Clear graph cache (call when users update skills)
  clearCache: () => {
    cachedGraph = null;
    cacheTimestamp = null;
  },

  // Scoring: Bayesian rating + match quality + recency + activity. Total budget = 100.
  // Availability and location were removed: NEXUS is a single-campus, fully virtual platform
  // (UB students, Jitsi sessions) so neither signal was meaningful, and keeping them as flat
  // placeholders just inflated every score uniformly.
  scoreCandidate: (candidate) => {
    const rating = Number(candidate.total_rating || 0);
    const ratingCount = Number(candidate.rating_count || 0);

    // Bayesian / Laplace-smoothed rating: blend the candidate's average rating with a
    // prior of 3.0/5 over 3 phantom reviews. Monotonic in count, never outranks a
    // genuinely well-reviewed teacher, and avoids the Wilson dip for n=1.
    const PRIOR_RATING = 3.0;
    const PRIOR_WEIGHT = 3;
    const adjusted = (rating * ratingCount + PRIOR_RATING * PRIOR_WEIGHT) / (ratingCount + PRIOR_WEIGHT);
    const ratingScore = (adjusted / 5) * 55; // up to 55 points

    // Match quality: how well the learner's interest aligned with the card title.
    // Falls back to substring if the column is missing (older callers).
    const matchQuality = candidate.match_quality || 'substring';
    const matchScore = matchQuality === 'exact' ? 35 : matchQuality === 'substring' ? 22 : 12;

    // Recency bonus: card has any created_at
    const recencyBonus = candidate.created_at ? 5 : 0;

    // Activity bonus: small bump for teachers who have actually been reviewed before
    const activityBonus = Math.min(ratingCount, 5);

    const total = ratingScore + matchScore + recencyBonus + activityBonus;
    return Math.max(0, Math.min(100, Math.round(total)));
  },
};

/**
 * Mirror of the text matcher's rule, used only as an extra accept path in
 * validateCycle so an exact-title cycle can never be rejected because the
 * embedding scored it just under the threshold.
 */
function fuzzyTextMatch(title, interest) {
  const a = EmbeddingService.normalize(title);
  const b = EmbeddingService.normalize(interest);
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;

  const interestTokens = new Set(b.split(' ').filter((token) => token.length >= 4));
  return a.split(' ').some((token) => token.length >= 4 && interestTokens.has(token));
}

/**
 * Semantic candidate retrieval.
 *
 * Filters mirror the text matcher exactly (active card, never the requesting
 * user) so the only thing that changes is how similarity is decided.
 */
async function findTeachersForSkillSemantic(skillName, excludeUserId, limit) {
  const result = await query(
    `SELECT
       u.id AS user_id,
       u.first_name,
       u.last_name,
       u.email,
       u.total_rating,
       u.rating_count,
       s.id AS skill_id,
       s.title AS skill_title,
       s.description AS skill_description,
       s.category,
       s.credits_required,
       s.duration_per_week,
       s.created_at
     FROM skills s
     JOIN users u ON u.id = s.user_id
     WHERE s.is_active = TRUE
       AND u.id <> $1
     ORDER BY s.created_at DESC`,
    [excludeUserId]
  );

  if (result.rows.length === 0) return [];

  const cardTexts = result.rows.map((row) => EmbeddingService.cardText(row));
  const vectors = await EmbeddingService.getEmbeddings([skillName, ...cardTexts]);
  const queryVector = vectors.get(EmbeddingService.hash(skillName));
  if (!queryVector) return [];

  const minimum = EmbeddingService.threshold();
  const scored = [];
  result.rows.forEach((row, index) => {
    const vector = vectors.get(EmbeddingService.hash(cardTexts[index]));
    if (!vector) return;
    const score = EmbeddingService.cosine(queryVector, vector);
    if (score < minimum) return;
    scored.push({ row, score });
  });

  scored.sort((a, b) => b.score - a.score);

  // Dedupe before slicing, so one teacher with several matching cards does not
  // consume several of the requested slots.
  const byUser = new Map();
  for (const { row, score } of scored) {
    if (byUser.has(row.user_id)) continue;
    const { hours, period } = parseDuration(row.duration_per_week);
    const { skill_description, ...rest } = row;
    byUser.set(row.user_id, {
      ...rest,
      time_commitment_hours: hours,
      time_commitment_period: period,
      match_quality: EmbeddingService.band(score),
      match_similarity: Math.round(score * 100),
    });
    if (byUser.size >= limit) break;
  }

  return Array.from(byUser.values());
}

/**
 * Semantic graph build.
 *
 * The one-active-sync-exchange rule is enforced here exactly as in the text
 * query: if it is lost, users already committed to a cycle get proposed into
 * another one.
 */
async function buildSkillGraphSemantic() {
  const [cardResult, wantResult] = await Promise.all([
    query(
      `SELECT s.id, s.user_id, s.title, s.description, s.category
         FROM skills s
         JOIN users u ON u.id = s.user_id
        WHERE s.is_active = TRUE
          AND u.is_active = TRUE
          AND u.active_sync_exchange_id IS NULL`
    ),
    query(
      `SELECT u.id AS user_id, i.skill
         FROM users u
         CROSS JOIN LATERAL unnest(u.skills_interested_in) AS i(skill)
        WHERE u.is_active = TRUE
          AND u.active_sync_exchange_id IS NULL`
    ),
  ]);

  if (cardResult.rows.length === 0 || wantResult.rows.length === 0) return {};

  const cards = cardResult.rows.map((row) => ({ ...row, text: EmbeddingService.cardText(row) }));
  const vectors = await EmbeddingService.getEmbeddings([
    ...cards.map((card) => card.text),
    ...wantResult.rows.map((want) => want.skill),
  ]);

  const cardVectors = cards
    .map((card) => ({ card, vector: vectors.get(EmbeddingService.hash(card.text)) }))
    .filter((entry) => entry.vector);

  const minimum = EmbeddingService.threshold();
  const graph = {};
  const seenEdges = new Set();

  // cards x interests. At single-university scale this is a few hundred by a
  // few hundred comparisons, and the result is cached for five minutes.
  for (const want of wantResult.rows) {
    const wantVector = vectors.get(EmbeddingService.hash(want.skill));
    if (!wantVector) continue;

    for (const { card, vector } of cardVectors) {
      if (card.user_id === want.user_id) continue;
      if (EmbeddingService.cosine(wantVector, vector) < minimum) continue;

      const edgeKey = `${card.user_id}|${want.user_id}|${card.title}`;
      if (seenEdges.has(edgeKey)) continue;
      seenEdges.add(edgeKey);

      if (!graph[card.user_id]) graph[card.user_id] = [];
      graph[card.user_id].push({
        toUser: want.user_id,
        skill: card.title,
        // Parity with the text graph, which records the offered card title on
        // both sides of the edge.
        wantSkill: card.title,
      });
    }
  }

  return graph;
}

function parseDuration(durationStr) {
  // Expect formats like '3 hrs/week' or '2 hrs/month'
  if (!durationStr || typeof durationStr !== 'string') {
    return { hours: null, period: null };
  }
  const m = durationStr.match(/(\d+)\s*hrs?\/(\w+)/i);
  if (!m) return { hours: null, period: null };
  return { hours: parseInt(m[1], 10), period: m[2].toLowerCase() };
}

// DFS-based cycle detection from a starting node
// Finds ALL cycles (not just the first one) from this start node
function detectCyclesFromNode(graph, startNode, maxLength) {
  const cycles = [];
  const path = [];
  const pathSet = new Set();

  function dfs(currentNode, depth) {
    if (depth > maxLength) return;
    
    path.push(currentNode);
    pathSet.add(currentNode);

    const neighbors = graph[currentNode] || [];
    for (const edge of neighbors) {
      const nextNode = edge.toUser;
      
      // Found a cycle back to start (need at least 2 nodes in cycle)
      if (nextNode === startNode && path.length >= 2) {
        const cycle = path.map((nodeId, idx) => {
          // Find the edge FROM this node TO the next node (what they offer)
          const nextNodeId = idx < path.length - 1 ? path[idx + 1] : startNode;
          const edgeToNext = (graph[nodeId] || []).find(e => e.toUser === nextNodeId);
          
          // Find the edge FROM the previous node TO this node (what they receive)
          const prevNodeId = idx === 0 ? path[path.length - 1] : path[idx - 1];
          const edgeFromPrev = (graph[prevNodeId] || []).find(e => e.toUser === nodeId);
          
          return {
            userId: nodeId,
            skill: edgeToNext ? edgeToNext.skill : null,
            wantSkill: edgeFromPrev ? edgeFromPrev.skill : null
          };
        });
        cycles.push(cycle);
        // Do NOT return here — continue DFS to find longer cycles too
      }
      // Continue DFS if not visited in current path
      else if (!pathSet.has(nextNode)) {
        dfs(nextNode, depth + 1);
      }
    }

    path.pop();
    pathSet.delete(currentNode);
  }

  dfs(startNode, 0);
  return cycles;
}

// Normalize cycle to canonical form (start from lexicographically smallest userId)
function normalizeCycle(cycle) {
  if (cycle.length === 0) return [];
  
  let minIndex = 0;
  for (let i = 1; i < cycle.length; i++) {
    if (cycle[i].userId < cycle[minIndex].userId) {
      minIndex = i;
    }
  }
  
  const normalized = [];
  for (let i = 0; i < cycle.length; i++) {
    normalized.push(cycle[(minIndex + i) % cycle.length].userId);
  }
  return normalized;
}


module.exports = GraphService;
