const ENTRY_PREFIX = "score.";
const MAX_KILLS = 9999;
const TOP_COUNT = 10;
const PAGE_SIZE = 24;
const MAX_BODY = 1024;
const SORTIE_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const json = (body, status = 200, headers = {}) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
});

function parseScore(value) {
  if (!value || typeof value.id !== "string" || !SORTIE_ID.test(value.id)) return null;
  const pilot = typeof value.pilot === "string" ? value.pilot.trim() : "";
  if (!pilot || [...pilot].length > 24 || /[\p{Cc}\p{Cf}]/u.test(pilot)) return null;
  const { kills, achievedAt } = value;
  if (!Number.isSafeInteger(kills) || kills < 1 || kills > MAX_KILLS) return null;
  if (!Number.isSafeInteger(achievedAt) || achievedAt < 1 || achievedAt >= 10 ** 13) return null;
  return { id: value.id.toLowerCase(), pilot, kills, achievedAt };
}

function scoreKey({ kills, achievedAt, id }) {
  return ENTRY_PREFIX + String(MAX_KILLS - kills).padStart(4, "0")
    + "." + String(achievedAt).padStart(13, "0") + "." + id;
}

async function readBody(request) {
  if (!request.body) return { error: 400 };
  const reader = request.body.getReader();
  const buffer = new Uint8Array(MAX_BODY);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > MAX_BODY) {
        await reader.cancel();
        return { error: 413 };
      }
      buffer.set(value, length);
      length += value.byteLength;
    }
    return { score: parseScore(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length)))) };
  } catch {
    return { error: 400 };
  } finally {
    reader.releaseLock();
  }
}

async function topScores(kv, submitted) {
  const scores = new Map();
  let cursor;
  // Lexicographic keys put high scores first. Distinct sorties write different KV keys.
  while (scores.size < TOP_COUNT) {
    const page = await kv.list({ limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) });
    const keys = page.keys.map(entry => entry.key).filter(key => key.startsWith(ENTRY_PREFIX));
    const records = await Promise.all(keys.map(key => kv.get(key, { type: "json" })));
    for (const [index, value] of records.entries()) {
      const score = parseScore(value);
      if (score && scoreKey(score) === keys[index] && !scores.has(score.id)) scores.set(score.id, score);
    }
    if (page.complete) break;
    if (!page.cursor || page.cursor === cursor) throw new Error("Invalid KV cursor");
    cursor = page.cursor;
  }
  // A just-written score may not have reached the node serving the key listing yet.
  const prior = submitted && scores.get(submitted.id);
  if (submitted && (!prior || scoreKey(submitted) <= scoreKey(prior))) scores.set(submitted.id, submitted);
  return [...scores.values()].sort((left, right) => {
    const a = scoreKey(left);
    const b = scoreKey(right);
    return a < b ? -1 : a > b ? 1 : 0;
  }).slice(0, TOP_COUNT);
}

export async function handleFlightLeaderboard(request, kv) {
  if (request.method !== "GET" && request.method !== "POST") {
    return json({ error: "method" }, 405, { Allow: "GET, POST" });
  }
  let submitted;
  if (request.method === "POST") {
    const origin = new URL(request.url).origin;
    if (request.headers.get("Origin") !== origin) return json({ error: "origin" }, 403);
    const type = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
    if (type !== "application/json") return json({ error: "content type" }, 415);
    const { error, score } = await readBody(request);
    if (error || !score || score.achievedAt > Date.now() + 300000) {
      return json({ error: "invalid score" }, error ?? 400);
    }
    submitted = score;
  }
  if (!kv) return json({ error: "unavailable" }, 503);
  try {
    if (submitted) await kv.put(scoreKey(submitted), JSON.stringify(submitted));
    return json({ scores: await topScores(kv, submitted), verification: "player-submitted" });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

export default function onRequest({ request }) {
  const kv = typeof FLIGHT_LEADERBOARD === "undefined" ? null : FLIGHT_LEADERBOARD;
  return handleFlightLeaderboard(request, kv);
}
