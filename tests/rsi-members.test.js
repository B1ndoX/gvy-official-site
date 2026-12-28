import test from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { syncMembers, fetchMembers, hash, decodeRoster, ROSTER_PATH, validateRosterAssets } from "../scripts/lib/rsi-members.mjs";
import { assertReadyToPromote, verifiedStatusReports, assertPublished, REQUIRED_CHECKS } from "../scripts/lib/rsi-sync-release.mjs";

const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082", "hex");
const record = (handle, name = handle) => ({ handle, name, rank: "星舰船员", avatar: `/media/${handle}/avatar/example.png` });
const escape = (value) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const cards = (items) => items.map((item) => `<li class="member-item js-member-item org-main org-visibility-V" data-org-sid="GVY">
  <a class="membercard" href="/citizens/${item.handle}"><span class="thumb"><img src="${item.avatar}"></span><span class="right">
  <span class="roles"><ul><li>CEO</li><li>HR</li></ul></span><span class="frontinfo"><span class="name-wrap"><span class="trans-03s name data4">${escape(item.name)}</span>
  <span class="nick">${item.handle}</span></span><span class="rank">${item.rank}</span></span></span></a><div></div></li>`).join("");
const page = (items, total = items.length) => ({ success: 1, code: "OK", data: { totalrows: total, html: cards(items) } });
const membersEndpoint = "https://robertsspaceindustries.com/api/orgs/getOrgMembers";
const initial = [record("Alpha"), record("Bravo"), record("Charlie")];
async function temporary(fn) {
  const root = await mkdtemp(resolve(tmpdir(), "gvy-member-test-"));
  try { await fn(root); } finally { await rm(root, { recursive: true, force: true }); }
}
function source(items, { image = png, failAvatar = false, conditional = false, calls = [] } = {}) {
  return async (url, options = {}) => {
    calls.push({ url, options });
    if (url === membersEndpoint) return Response.json(page(items));
    if (failAvatar) return new Response("not an image", { headers: { "content-type": "text/html" } });
    if (conditional && options.headers["If-None-Match"] === '"unchanged"') return new Response(null, { status: 304 });
    return new Response(image, { headers: { "content-type": "image/png", etag: '"unchanged"' } });
  };
}
async function snapshot(root) {
  const files = {};
  async function walk(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const next = resolve(path, entry.name);
      if (entry.isDirectory()) await walk(next); else files[next.slice(root.length)] = hash(await readFile(next));
    }
  }
  await walk(root); return files;
}

test("public member parser balances nested roles and preserves escaped display names/handles", async () => {
  const parse = async (value) => fetchMembers(async () => Response.json(value));
  const parsed = await parse(page([record("Handle_123", '<Alice & "Bob">')]));
  assert.equal(parsed.total, 1); assert.equal(parsed.members[0].name, '<Alice & "Bob">');
  assert.equal(parsed.members[0].handle, "Handle_123"); assert.equal(parsed.members[0].rank, "星舰船员");
  const wrong = page(initial);
  wrong.data.html = wrong.data.html.replace('data-org-sid="GVY"', 'data-org-sid="OTHER"');
  await assert.rejects(parse(wrong), /organization/);
  const truncated = page(initial);
  truncated.data.html = truncated.data.html.slice(0, -5);
  await assert.rejects(parse(truncated), /truncated/);
  await assert.rejects(parse(page([{ ...record("Alpha"), avatar: "https://example.com/avatar.png" }])), /host/);
  await assert.rejects(parse(page(initial, 0)), /total/);
});

test("membership beyond 32 follows official pagination once per required page and rejects partial/duplicate data", async () => {
  const records = Array.from({ length: 33 }, (_, i) => record(`member${i}`));
  const calls = [];
  const fetchImpl = async (url, options) => {
    if (url !== membersEndpoint) return new Response("presentation page denied", { status: 403 });
    calls.push({ url, options });
    return Response.json(page(calls.length === 1 ? records.slice(0, 32) : records.slice(32), 33));
  };
  assert.equal((await fetchMembers(fetchImpl)).members.length, 33);
  assert.equal(calls.length, 2);
  for (const [i, { options }] of calls.entries()) {
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(options.body), { symbol: "GVY", page: i + 1, pagesize: 32 });
  }
  for (const last of [page([], 33), page(records.slice(32), 34), page(records.slice(31), 33)]) {
    const parts = [page(records.slice(0, 32), 33), last];
    await assert.rejects(fetchMembers(async () => Response.json(parts.shift())), /pagination/);
  }
  await assert.rejects(fetchMembers(async () => Response.json(page([record("Same"), record("same")]))), /duplicate/);
});

test("one page validates hidden counts, source format and organization on every card", async () => {
  const mixed = page(initial, 4);
  mixed.data.html += '<li class="js-member-item org-visibility-R" data-org-sid="GVY"></li>';
  const parsed = await fetchMembers(async () => Response.json(mixed));
  assert.equal(parsed.redacted, 1);
  assert.equal(parsed.members.length, 3);
  const json = { headers: { "content-type": "application/json ; charset=utf-8" } };
  assert.equal((await fetchMembers(async () => Response.json(mixed, json))).total, 4);
  await assert.rejects(fetchMembers(async () => new Response("<html>interstitial</html>", {headers: {"content-type": "text/html"}})), /content-type/);
  for (const bad of [page(initial, 1001), page(initial, 32), { ...page(initial), success: 0 }, { ...page(initial), code: "error" }]) {
    await assert.rejects(fetchMembers(async () => Response.json(bad)));
  }
});

test("a transient source error can recover, but explicit backoff and oversized bodies stop immediately", async () => {
  let calls = 0;
  const roster = await fetchMembers(async () => ++calls === 1
    ? new Response("unavailable", { status: 503 }) : Response.json(page(initial)));
  assert.equal(calls, 2);
  assert.equal(roster.total, initial.length);
  calls = 0;
  await assert.rejects(fetchMembers(async () => {
    calls++;
    return new Response("back off", { status: 503, headers: { "retry-after": "120" } });
  }), /page 1 HTTP 503/);
  assert.equal(calls, 1);
  for (const response of [
    Response.json(page(initial), { headers: { "content-length": "2000001" } }),
    Response.json("x".repeat(2_000_001)),
  ]) {
    await assert.rejects(fetchMembers(async () => response), /response too large/);
    assert.ok(response.bodyUsed);
  }
});

test("source failures stop at the failing stage and never overwrite the published roster", () => temporary(async root => {
  await syncMembers({ root, fetchImpl: source(initial) });
  const before = await snapshot(root);
  for (const [stage, status] of [["page 1",403], ["page 1",304], ["page 1",429], ["page 2",403], ["avatar",403]]) {
    let calls = 0, rejected;
    const fetchImpl = async (url) => {
      calls++;
      if (stage === "page 2" && calls === 1) return Response.json(page(Array.from({length:32}, (_,i)=>record("m"+i)),33));
      if (stage === "avatar" && url === membersEndpoint) return Response.json(page(initial));
      rejected = new Response(status === 304 ? null : "untrusted response", {status});
      return rejected;
    };
    await assert.rejects(syncMembers({root,fetchImpl}), new RegExp(stage + ".*HTTP " + status));
    assert.equal(calls, stage === "page 1" ? 1 : 2);
    if (rejected.body) assert.equal(rejected.bodyUsed, true);
    assert.deepEqual(await snapshot(root), before);
  }
}));

test("snapshot applies joins, leaves, rename, rank, and same-URL avatar content changes; A to B to A remains correct", () => temporary(async (root) => {
  await syncMembers({ root, fetchImpl: source(initial) });
  const a = decodeRoster(await readFile(resolve(root, ROSTER_PATH), "utf8"));
  const edited = [record("Alpha", "New Name"), { ...record("Bravo"), rank: "深航舰长" }, record("Delta")];
  const image = Buffer.concat([png, Buffer.from("changed image bytes")]);
  assert.equal((await syncMembers({ root, fetchImpl: source(edited, { image }) })).changed, true);
  const b = await validateRosterAssets(root);
  assert.deepEqual(b.members.map((v) => v.handle), ["Alpha", "Bravo", "Delta"]);
  assert.equal(b.members[0].name, "New Name"); assert.equal(b.members[1].rank, "深航舰长");
  assert.notEqual(b.members[0].avatar, a.members[0].avatar);
  assert.equal((await syncMembers({ root, fetchImpl: source(initial) })).changed, true);
  const restored = await validateRosterAssets(root);
  assert.deepEqual(restored.members, a.members);
}));

test("unchanged data and conditional avatar 304 make no writes, deduplicate shared avatars, and do not add timestamps", () => temporary(async (root) => {
  const shared = initial.map((v) => ({ ...v, avatar: "/media/shared/avatar/default.png" }));
  const calls = [];
  await syncMembers({ root, fetchImpl: source(shared, { calls }) });
  assert.equal(calls.length, 2);
  const before = await snapshot(root);
  calls.length = 0;
  const result = await syncMembers({ root, fetchImpl: source(shared, { calls, conditional: true }), now: new Date("2030-01-01Z") });
  assert.equal(result.changed, false); assert.equal(calls.length, 2);
  assert.deepEqual(await snapshot(root), before);
}));

test("empty, greatly reduced, broken avatar or incomplete inputs leave every old byte intact", () => temporary(async (root) => {
  await syncMembers({ root, fetchImpl: source(initial) }); const before = await snapshot(root);
  await assert.rejects(syncMembers({ root, fetchImpl: source([]) }));
  await assert.rejects(syncMembers({ root, fetchImpl: source(initial.slice(0, 1)) }), /50%/);
  await assert.rejects(syncMembers({ root, fetchImpl: source(initial, { failAvatar: true }) }), /raster/);
  const truncated = page(initial);
  truncated.data.html = truncated.data.html.slice(0, -5);
  await assert.rejects(syncMembers({ root, fetchImpl: async () => Response.json(truncated) }), /truncated/);
  assert.deepEqual(await snapshot(root), before);
}));

test("asset validation rejects corrupted local avatar bytes", () => temporary(async (root) => {
  await syncMembers({ root, fetchImpl: source(initial) });
  const roster = await validateRosterAssets(root);
  await writeFile(resolve(root, roster.members[0].avatar), "broken");
  await assert.rejects(validateRosterAssets(root));
}));

const candidate = "a".repeat(40), base = "b".repeat(40);
const gate = () => ({ base, currentMain: base, candidate,
  run: { id: 123, check_suite_id: 42, head_sha: candidate, event: "workflow_dispatch", path: ".github/workflows/verify.yml", conclusion: "success" },
  checks: REQUIRED_CHECKS.map((name, index) => ({ name, head_sha: candidate, app: { id: 15368 }, status: "completed", conclusion: "success",
    check_suite: { id: 42 }, html_url: `https://github.com/B1ndoX/gvy-official-site/actions/runs/123/job/${index + 1}` })),
  paths: [ROSTER_PATH, "config/rsi-member-source.json"] });
test("automated promotion refuses changed main, failed/missing/foreign checks and every non-roster source mutation", () => {
  assertReadyToPromote(gate());
  assert.throws(() => assertReadyToPromote({ ...gate(), currentMain: candidate }), /main changed/);
  assert.throws(() => assertReadyToPromote({ ...gate(), checks: [] }), /required check/);
  const wrong = gate(); wrong.checks[0].conclusion = "failure"; assert.throws(() => assertReadyToPromote(wrong));
  const fake = gate(); fake.checks[0].app.id = 1; assert.throws(() => assertReadyToPromote(fake));
  for (const path of ["index.html", "assets/fleet-command-brawl.js", "../outside", ".github/workflows/verify.yml"]) {
    assert.throws(() => assertReadyToPromote({ ...gate(), paths: [path] }), /unexpected/);
  }
});

test("protected-branch result reports reference the actual exact-SHA successful CI jobs and refuse unverified results", () => {
  const reports = verifiedStatusReports(gate());
  assert.deepEqual(reports.map((report) => report.context), REQUIRED_CHECKS);
  assert.ok(reports.every((report) => report.state === "success" && report.target_url.includes("/actions/runs/123/job/")));
  for (const change of [
    { currentMain: candidate }, { checks: [] }, { run: { ...gate().run, conclusion: "failure" } },
    { paths: ["index.html"] },
  ]) assert.throws(() => verifiedStatusReports({ ...gate(), ...change }));
  const wrong = gate(); wrong.checks[0].head_sha = base; assert.throws(() => verifiedStatusReports(wrong));
  const forgedLink = gate(); forgedLink.checks[0].html_url = "https://example.com/fake"; assert.throws(() => verifiedStatusReports(forgedLink));
  const otherRun = gate(); otherRun.checks[0].check_suite.id = 999; assert.throws(() => verifiedStatusReports(otherRun));
});

test("weekly source refusal records the retained snapshot quietly, but local and state failures stay fatal", () => temporary(async root => {
  await syncMembers({ root, fetchImpl: source(initial) });
  const before = await snapshot(root);
  const entry = new URL("../scripts/run-rsi-member-sync.mjs", import.meta.url);
  for (const scenario of ["page", "avatar", "interrupted", "status-write", "bad-base"]) {
    if (scenario === "bad-base") await writeFile(resolve(root, ROSTER_PATH), "broken");
    // Exercise the actual runner. Only the fixture is writable and real child processes are forbidden.
    const run = spawnSync(process.execPath, ["--permission", "--allow-fs-read=*", "--allow-fs-write=" + root,
      "--input-type=module", "-e", `
      import child from "node:child_process";
      import { syncBuiltinESMExports } from "node:module";
      import { readFileSync } from "node:fs";
      child.execFile = (cmd, args, opts, done) => {
        console.log("command", cmd, args[0]);
        if (args[0] === "hash-object") console.log("record", JSON.stringify(JSON.parse(readFileSync(args.at(-1)))));
        if (args[0] === "push") {
          console.log("target", args.at(-1));
          if (process.env.SCENARIO === "status-write") return done(new Error("cannot write status"));
        }
        done(null, { stdout: ["status", "ls-remote"].includes(args[0]) ? "" : "${base}" });
      };
      syncBuiltinESMExports();
      globalThis.fetch = async url => {
        console.log("source request");
        if (process.env.SCENARIO === "interrupted") return new Response(new ReadableStream({
          start(controller) { controller.error(new TypeError("connection reset")); }
        }), { headers: { "Content-Type": "application/json" } });
        if (process.env.SCENARIO === "avatar" && url === "${membersEndpoint}") return Response.json(${JSON.stringify(page(initial))});
        return new Response("denied", {status: process.env.SCENARIO === "avatar" ? 429 : 403});
      };
      await import("${entry.href}");
    `], { cwd: root, env: { TMPDIR: root, SCENARIO: scenario, GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/main",
      GITHUB_REPOSITORY: "B1ndoX/gvy-official-site", GITHUB_SERVER_URL: "https://github.com",
      GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1" }, encoding: "utf8", timeout: 10000 });
    const record = JSON.parse(run.stdout.match(/^record (.+)$/m)?.[1] ?? "null");
    assert.ok(record, run.stderr);
    assert.equal(record.success, false);
    assert.equal(record.publishedCommit, base);
    assert.equal(record.memberCount, scenario === "bad-base" ? undefined : initial.length);
    assert.equal(record.rosterSha256, scenario === "bad-base" ? undefined : before["/" + ROSTER_PATH]);
    assert.match(run.stdout, /target [a-f0-9]+:refs\/heads\/automation\/rsi-members-state/);
    assert.doesNotMatch(run.stdout, /command gh|command git switch|target .*:refs\/heads\/main/);
    if (scenario !== "bad-base") {
      const expected = { avatar: /avatar HTTP 429/, interrupted: /page 1 response interrupted/ };
      assert.match(record.error, expected[scenario] ?? /page 1 HTTP 403/);
      assert.deepEqual(await snapshot(root), before);
    } else assert.doesNotMatch(run.stdout, /source request/);
    if (scenario === "status-write" || scenario === "bad-base") {
      assert.equal(run.status, 1);
      assert.match(run.stderr, scenario === "status-write" ? /cannot write status/ : /invalid roster envelope/);
    } else {
      assert.equal(run.status, 0, run.stderr);
      assert.equal(record.outcome, "retained");
      assert.doesNotMatch(run.stderr + run.stdout, /::warning|::error/);
    }
  }
}));

test("public deployment verification checks exact bytes on both ordinary roots and content-addressed avatars", () => temporary(async (root) => {
  await mkdir(resolve(root, "dist/assets/js"), { recursive: true });
  await mkdir(resolve(root, "dist/assets/member-avatars"), { recursive: true });
  const avatar = `./assets/member-avatars/${hash(png)}.png`;
  const files = { "index.html": Buffer.from("home"), "member-brawl.html": Buffer.from("arena"),
    [ROSTER_PATH]: Buffer.from("snapshot"), [avatar.slice(2)]: png };
  for (const [path, bytes] of Object.entries(files)) await writeFile(resolve(root, "dist", path), bytes);
  const urls = [];
  const fetchImpl = async (url) => { urls.push(url); const p = new URL(url).pathname.slice(1); return new Response(files[p || "index.html"]); };
  const roster = { members: [{ avatar }] };
  await assertPublished({ root, roster, fetchImpl }); assert.equal(urls.length, 8);
  await assert.rejects(assertPublished({ root, roster, fetchImpl: async () => new Response("old snapshot") }), /bytes differ/);
}));
