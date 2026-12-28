import { getStore } from "@edgeone/pages-blob";

const ENTRY_PREFIX = "score.";
const MAX_KILLS = 9999;
const TOP_COUNT = 10;
const MAX_BODY = 1024;
const SORTIE_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// Production only, both the apex and www host. Normalised with URL, so scheme,
// default port, case and punycode are handled by the platform rather than by
// string comparison.
const PUBLIC_ORIGINS = new Set(["https://www.gvyvoyagers.vip", "https://gvyvoyagers.vip"]);

// The expected origin must never be derived from request.url: the edge gateway
// rebuilds the URL it hands to a Cloud Function, so comparing it with the
// browser Origin rejected every real submission on 2026-11-29. Fetch Metadata
// is computed by the browser and survives URL rewriting, so it decides first;
// the explicit allowlist covers browsers that do not send it.
//
// This check is anti-CSRF defence in depth only. Scores are player-declared and
// a direct HTTPS client can post without any browser header, so a request that
// carries neither header is accepted instead of rejected: refusing it only
// re-arms the outage, it does not protect the data. Field, length and sortie
// validation plus the write path remain the real boundary.
function writesFromSite(request) {
  const site = request.headers.get("Sec-Fetch-Site");
  // Forbidden header: only the browser can set it, and a page that is not the
  // site can only ever produce "cross-site". "none" means no page initiated the
  // request, which is the same class as a headerless client, so it is not a
  // rejection on its own; embedded browsers must not be locked out by it.
  if (site === "cross-site") return false;
  if (site === "same-origin") return true;
  const origin = request.headers.get("Origin");
  if (origin === null) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:" && PUBLIC_ORIGINS.has(parsed.origin);
  } catch {
    return false; // Includes the opaque "null" origin of sandboxed documents.
  }
}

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

function bodySize(text) {
  return typeof Buffer === "function" && typeof Buffer.byteLength === "function"
    ? Buffer.byteLength(text, "utf8")
    : new TextEncoder().encode(text).byteLength;
}

function concat(chunks, length) {
  if (chunks.length === 1) return chunks[0];
  const merged = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

// The platform does not always hand a Cloud Function a WHATWG body stream: the
// 2026-11-29 deployment crashed with "request.body.getReader is not a function"
// as soon as the origin gate stopped rejecting every POST. Accept every shape it
// has been observed to use, and never throw out of here.
async function bodyText(request) {
  const body = request.body;
  if (typeof request.text === "function") {
    try {
      return await request.text();
    } catch {
      // Fall through to the shapes below.
    }
  }
  if (typeof body === "string") return body;
  if (body instanceof Uint8Array) return new TextDecoder("utf-8", { fatal: true }).decode(body);
  if (body && typeof body.getReader === "function") {
    const reader = body.getReader();
    const chunks = [];
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (length + value.byteLength > MAX_BODY) return null;
        chunks.push(value);
        length += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(concat(chunks, length));
  }
  if (body && typeof body[Symbol.asyncIterator] === "function") {
    const chunks = [];
    let length = 0;
    for await (const chunk of body) {
      const bytes = typeof chunk === "string" ? new TextEncoder().encode(chunk) : chunk;
      if (length + bytes.byteLength > MAX_BODY) return null;
      chunks.push(bytes);
      length += bytes.byteLength;
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(concat(chunks, length));
  }
  return undefined;
}

async function readBody(request) {
  try {
    const declared = Number(request.headers?.get?.("Content-Length"));
    if (Number.isFinite(declared) && declared > MAX_BODY) return { error: 413 };
    const text = await bodyText(request);
    if (text === null) return { error: 413 };
    if (typeof text !== "string") {
      // Leave a record of the shape instead of only a bare 400.
      console.warn("flight leaderboard unreadable body", {
        hasText: typeof request.text === "function",
        body: request.body === null ? "null" : typeof request.body,
        reader: typeof request.body?.getReader === "function",
        iterator: typeof request.body?.[Symbol.asyncIterator] === "function",
      });
      return { error: 400 };
    }
    if (bodySize(text) > MAX_BODY) return { error: 413 };
    return { score: parseScore(JSON.parse(text)) };
  } catch {
    return { error: 400 };
  }
}

async function topScores(store, submitted) {
  const { blobs } = await store.list({ prefix: ENTRY_PREFIX, consistency: "strong" });
  const keys = blobs.map(entry => entry.key).sort();
  const scores = new Map();
  // Only fetch another batch if duplicates or invalid records leave gaps.
  for (let offset = 0; offset < keys.length && scores.size < TOP_COUNT; offset += TOP_COUNT) {
    const batch = keys.slice(offset, offset + TOP_COUNT);
    const records = await Promise.all(batch.map(key => store.get(key, { type: "json", consistency: "strong" })));
    for (const [index, value] of records.entries()) {
      const score = parseScore(value);
      if (score && scoreKey(score) === batch[index] && !scores.has(score.id)) scores.set(score.id, score);
    }
  }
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
    if (!writesFromSite(request)) {
      // Keep the rejection diagnosable: the first incident was only visible as a generic 403.
      console.warn("flight leaderboard rejected write", {
        url: request.url,
        origin: request.headers.get("Origin"),
        site: request.headers.get("Sec-Fetch-Site"),
        host: request.headers.get("host"),
      });
      return json({ error: "origin" }, 403);
    }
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
    if (submitted) await kv.set(scoreKey(submitted), JSON.stringify(submitted));
    return json({ scores: await topScores(kv, submitted), verification: "player-submitted" });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

export default function onRequest({ request }) {
  return handleFlightLeaderboard(request, getStore({ name: "flight-leaderboard", consistency: "strong" }));
}
