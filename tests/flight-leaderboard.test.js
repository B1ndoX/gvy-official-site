import assert from "node:assert/strict";
import test from "node:test";
import { Readable } from "node:stream";
import { handleFlightLeaderboard } from "../cloud-functions/api/flight-leaderboard.js";

const url = "https://www.gvyvoyagers.vip/api/flight-leaderboard";
const origin = new URL(url).origin;
const achievedAt = Date.now() - 60_000;
const sortie = (number, kills, time = achievedAt) => ({
  id: "00000000-0000-4000-8000-" + String(number).padStart(12, "0"),
  pilot: "远航 " + number,
  kills,
  achievedAt: time,
});

function post(score, source = origin, type = "application/json") {
  return new Request(url, {
    method: "POST",
    headers: { Origin: source, "Content-Type": type },
    body: JSON.stringify(score),
  });
}

function postWith(score, { target = url, headers = {} } = {}) {
  return new Request(target, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(score),
  });
}

function mockStorage({ hideKeys = false } = {}) {
  const storage = new Map();
  return {
    storage,
    async set(key, value) { storage.set(key, value); },
    async get(key) { return storage.has(key) ? JSON.parse(storage.get(key)) : null; },
    async list() {
      const entries = hideKeys ? [] : [...storage.keys()];
      return { blobs: entries.map(key => ({ key })) };
    },
  };
}

test("parallel submissions survive, retry is idempotent and ties use the earlier score", async t => {
  const kv = mockStorage();
  const valid = Array.from({ length: 32 }, (_, index) => sortie(index + 1, index % 8 + 1, achievedAt + index));
  const responses = await Promise.all(valid.map(score => handleFlightLeaderboard(post(score), kv)));
  for (const response of responses) assert.equal(response.status, 200);
  const reads = t.mock.method(kv, "get").mock;
  await handleFlightLeaderboard(post(valid[7]), kv);
  assert.equal(kv.storage.size, 32);
  assert.equal(reads.callCount(), 10);
  reads.resetCalls();
  const result = await handleFlightLeaderboard(new Request(url), kv);
  assert.equal(reads.callCount(), 10);
  assert.equal(result.headers.get("cache-control"), "no-store");
  const { scores, verification } = await result.json();
  const expected = valid.sort((a, b) => b.kills - a.kills || a.achievedAt - b.achievedAt).slice(0, 10);
  assert.deepEqual(scores, expected);
  assert.equal(verification, "player-submitted");
});

test("invalid and mismatched records are skipped when filling the top ten", async () => {
  const kv = mockStorage();
  const entries = Array.from({ length: 12 }, (_, index) => sortie(index + 1, 12 - index));
  await Promise.all(entries.map(score => handleFlightLeaderboard(post(score), kv)));
  const [first, second] = [...kv.storage.keys()].sort();
  kv.storage.set(first, "{}");
  kv.storage.set(second, JSON.stringify(entries[0]));
  const result = await handleFlightLeaderboard(new Request(url), kv);
  assert.deepEqual((await result.json()).scores, entries.slice(2));
});

test("pagination collects unique sorties even if earlier pages include updated scores", async () => {
  const kv = mockStorage();
  const entries = Array.from({ length: 24 }, (_, index) => sortie(1, 100 - index));
  entries.push(...Array.from({ length: 10 }, (_, index) => sortie(index + 2, index + 1)));
  await Promise.all(entries.map(score => handleFlightLeaderboard(post(score), kv)));
  const result = await handleFlightLeaderboard(new Request(url), kv);
  const { scores } = await result.json();
  assert.equal(scores.length, 10);
  assert.deepEqual(scores.map(score => score.kills), [100, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
});

test("submission response includes a score while the storage listing catches up", async () => {
  const kv = mockStorage({ hideKeys: true });
  const score = sortie(1, 12);
  const res = await handleFlightLeaderboard(post(score), kv);
  assert.deepEqual((await res.json()).scores, [score]);
  assert.equal(kv.storage.size, 1);
});

test("unauthorized browser origin, malformed data, and missing storage fail without writing", async () => {
  const kv = mockStorage();
  const score = sortie(1, 12);
  assert.equal((await handleFlightLeaderboard(post(score, "https://example.com"), kv)).status, 403);
  assert.equal((await handleFlightLeaderboard(post(score, origin, "text/plain"), kv)).status, 415);
  assert.equal((await handleFlightLeaderboard(post({ ...score, kills: -1 }), kv)).status, 400);
  assert.equal((await handleFlightLeaderboard(post({ ...score, pilot: "🚀".repeat(500) }), kv)).status, 413);
  assert.equal((await handleFlightLeaderboard(new Request(url, { method: "DELETE" }), kv)).status, 405);
  assert.equal((await handleFlightLeaderboard(new Request(url), null)).status, 503);
  assert.equal(kv.storage.size, 0);
});

test("a gateway that rewrites request.url still accepts the site's own submission", async () => {
  const kv = mockStorage();
  const score = sortie(1, 9);
  const res = await handleFlightLeaderboard(postWith(score, {
    target: "http://127.0.0.1:9000/api/flight-leaderboard",
    headers: { Origin: origin, "Sec-Fetch-Site": "same-origin" },
  }), kv);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).scores, [score]);
  assert.equal(kv.storage.size, 1);
});

test("cross-site pages and opaque origins stay rejected", async () => {
  const kv = mockStorage();
  const score = sortie(1, 9);
  // A page on another site can only ever produce this value, whatever its Origin says.
  assert.equal((await handleFlightLeaderboard(postWith(score, {
    headers: { Origin: origin, "Sec-Fetch-Site": "cross-site" },
  }), kv)).status, 403);
  assert.equal((await handleFlightLeaderboard(postWith(score, { headers: { Origin: "null" } }), kv)).status, 403);
  assert.equal((await handleFlightLeaderboard(postWith(score, {
    headers: { Origin: "https://evil.test", "Sec-Fetch-Site": "same-site" },
  }), kv)).status, 403);
  assert.equal(kv.storage.size, 0);
});

test("an embedded browser reporting no page initiator is not locked out", async () => {
  const kv = mockStorage();
  const score = sortie(1, 9);
  assert.equal((await handleFlightLeaderboard(postWith(score, {
    headers: { Origin: origin, "Sec-Fetch-Site": "none" },
  }), kv)).status, 200);
  // It still falls back to the allowlist, so a hostile Origin is rejected.
  assert.equal((await handleFlightLeaderboard(postWith(score, {
    headers: { Origin: "https://evil.test", "Sec-Fetch-Site": "none" },
  }), kv)).status, 403);
  assert.equal(kv.storage.size, 1);
});

test("browsers without fetch metadata fall back to the public origin allowlist", async () => {
  const kv = mockStorage();
  const score = sortie(1, 9);
  assert.equal((await handleFlightLeaderboard(post(score, "https://gvyvoyagers.vip"), kv)).status, 200);
  assert.equal((await handleFlightLeaderboard(post(score, "http://www.gvyvoyagers.vip"), kv)).status, 403);
  assert.equal((await handleFlightLeaderboard(post(score, "https://www.gvyvoyagers.vip.example"), kv)).status, 403);
  assert.equal(kv.storage.size, 1);
});

test("a proxy that strips browser headers does not take submissions down", async () => {
  const kv = mockStorage();
  const score = sortie(1, 9);
  const res = await handleFlightLeaderboard(postWith(score), kv);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).scores, [score]);
  assert.equal(kv.storage.size, 1);
});

function bareRequest({ headers = {}, body } = {}) {
  return { method: "POST", url, headers: new Headers(headers), body };
}

test("a runtime body that is not a WHATWG stream still parses", async () => {
  const kv = mockStorage();
  const score = sortie(1, 7);
  const payload = JSON.stringify(score);
  const headers = { Origin: origin, "Content-Type": "application/json" };
  const shapes = {
    buffer: Buffer.from(payload),
    "node stream": Readable.from([Buffer.from(payload)]),
    string: payload,
  };
  for (const [shape, body] of Object.entries(shapes)) {
    const res = await handleFlightLeaderboard(bareRequest({ headers, body }), kv);
    assert.equal(res.status, 200, shape);
    assert.deepEqual((await res.json()).scores, [score], shape);
  }
  assert.equal(kv.storage.size, 1);
});

test("an unknown body shape answers 400 instead of crashing", async () => {
  const kv = mockStorage();
  const headers = { Origin: origin, "Content-Type": "application/json" };
  assert.equal((await handleFlightLeaderboard(bareRequest({ headers, body: {} }), kv)).status, 400);
  assert.equal((await handleFlightLeaderboard(bareRequest({ headers }), kv)).status, 400);
  assert.equal(kv.storage.size, 0);
});

test("oversized bodies are refused on every shape", async () => {
  const kv = mockStorage();
  const headers = { Origin: origin, "Content-Type": "application/json" };
  assert.equal((await handleFlightLeaderboard(bareRequest({ headers, body: Buffer.alloc(4096, 0x20) }), kv)).status, 413);
  assert.equal((await handleFlightLeaderboard(bareRequest({ headers, body: Readable.from([Buffer.alloc(4096, 0x20)]) }), kv)).status, 413);
  assert.equal(kv.storage.size, 0);
});
