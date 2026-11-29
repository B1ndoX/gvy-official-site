import assert from "node:assert/strict";
import test from "node:test";
import onRequest, { handleFlightLeaderboard } from "../edge-functions/api/flight-leaderboard.js";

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

function mockStorage({ hideKeys = false } = {}) {
  const storage = new Map();
  return {
    storage,
    async put(key, value) { storage.set(key, value); },
    async get(key) { return storage.has(key) ? JSON.parse(storage.get(key)) : null; },
    async list({ limit, cursor }) {
      const entries = hideKeys ? [] : [...storage.keys()].sort().filter(key => !cursor || key >= cursor);
      return { keys: entries.slice(0, limit).map(key => ({ key })), complete: entries.length <= limit, cursor: entries[limit] };
    },
  };
}

test("parallel submissions survive, retry is idempotent and ties use the earlier score", async () => {
  const kv = mockStorage();
  const valid = Array.from({ length: 32 }, (_, index) => sortie(index + 1, index % 8 + 1, achievedAt + index));
  const responses = await Promise.all(valid.map(score => handleFlightLeaderboard(post(score), kv)));
  for (const response of responses) assert.equal(response.status, 200);
  await handleFlightLeaderboard(post(valid[7]), kv);
  assert.equal(kv.storage.size, 32);
  const result = await handleFlightLeaderboard(new Request(url), kv);
  assert.equal(result.headers.get("cache-control"), "no-store");
  const { scores, verification } = await result.json();
  const expected = valid.sort((a, b) => b.kills - a.kills || a.achievedAt - b.achievedAt).slice(0, 10);
  assert.deepEqual(scores, expected);
  assert.equal(verification, "player-submitted");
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
  assert.equal((await onRequest({ request: new Request(url) })).status, 503);
  assert.equal(kv.storage.size, 0);
});
