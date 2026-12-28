import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

import notFoundHandler from "../edge-functions/[[default]].js";
import { middleware } from "../middleware.js";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const packageJson = JSON.parse(await read("package.json"));
const edgeone = JSON.parse(await read("edgeone.json"));
const media = JSON.parse(await read("config/production-media.json"));
const homepage = await read("index.html");
const heroController = await read("assets/js/hero-video-controller.js");
const checkJavaScript = await read("scripts/check-js.mjs");
const checkEdgeOne = await read("scripts/check-edgeone-media.mjs");
const monitorScript = await read("scripts/monitor-production.mjs");
const verifyWorkflow = await read(".github/workflows/verify.yml");
const monitorWorkflow = await read(".github/workflows/production-monitor.yml");
const notFoundPage = await read("404.html");
const buildScript = await read("scripts/build-site.mjs");
const outputAudit = await read("scripts/check-production-output.mjs");
const publisherRunner = await read("tools/gallery-publisher/run-server-macos.zsh");
const publisherProcess = await read("tools/gallery-publisher/lib/process.mjs");

test("development and cloud builds use the same exact Node version", async () => {
  assert.equal((await read(".node-version")).trim(), "24.18.0");
  assert.equal((await read(".nvmrc")).trim(), "24.18.0");
  assert.equal(packageJson.engines.node, "24.18.0");
  assert.equal(JSON.parse(await read("package-lock.json")).packages[""].engines.node, "24.18.0");
  assert.equal(edgeone.nodeVersion, "24.18.0");
  assert.equal(edgeone.installCommand, "node scripts/check-node.mjs && npm --version && npm ci --ignore-scripts --omit=dev");
  assert.equal(edgeone.buildCommand, "npm run verify:edgeone");
  assert.equal(packageJson.scripts["test:site"], "node --test tests/*.test.js");
  assert.match(packageJson.scripts["verify:edgeone"], /GVY_SKIP_MEDIA_METADATA=1/);
  assert.match(packageJson.scripts["verify:edgeone"], /npm run test:site && npm run check:js && npm run build && npm run check:dist/);
  assert.match(packageJson.scripts["verify:site"], /npm run test:site && npm run check:js && npm run build && npm run check:dist/);
  assert.match(packageJson.scripts.verify, /gallery:publisher:test/);
  assert.doesNotMatch(verifyWorkflow, /node-version:\s*22\.11\.0/);
  assert.match(verifyWorkflow, /Select verification scope/);
  assert.match(verifyWorkflow, /if: \$\{\{ always\(\) \}\}/);
  assert.match(verifyWorkflow, /node-version-file:\s*\.node-version/);
  assert.ok(verifyWorkflow.includes("name: Deployable site on Node 24"));
  assert.ok(verifyWorkflow.includes("name: Affected tools and browser checks on Node 24"));
  assert.match(verifyWorkflow, /ffmpeg-macos-x86_64-v7\.1/);
  assert.match(verifyWorkflow, /FFMPEG_SHA256: [0-9a-f]{64}\b/);
  const checksum = verifyWorkflow.indexOf("shasum -a 256 -c -");
  assert.ok(checksum > 0 && checksum < verifyWorkflow.indexOf("unzip -p"));
  assert.match(verifyWorkflow, /GVY_FFMPEG/);
  assert.doesNotMatch(verifyWorkflow, /brew install ffmpeg/);
  assert.match(verifyWorkflow, /libwebp/);
});

test("production output is self-audited and includes a crawl-safe 404 document", () => {
  assert.equal(packageJson.scripts["check:dist"], "node scripts/check-production-output.mjs");
  assert.deepEqual(edgeone.rewrites, []);
  assert.match(buildScript, /"404\.html"/);
  assert.match(outputAudit, /missing production references/);
  assert.match(outputAudit, /non-production directory leaked into dist/);
  assert.match(notFoundPage, /name="robots" content="noindex, nofollow"/);
  assert.match(notFoundPage, /返回舰队主页/);
});

test("publisher bootstrap is reproducible and contains no maintainer-specific runtime path", () => {
  assert.match(publisherRunner, /npm ci --ignore-scripts --no-audit --no-fund/);
  assert.doesNotMatch(publisherRunner, /npm install/);
  assert.doesNotMatch(publisherProcess, /\/Users\/bindox/);
  assert.match(publisherProcess, /GVY_FFMPEG/);
  assert.match(publisherProcess, /\/usr\/local\/bin\/ffmpeg/);
});

test("deployed brawl runtime is included in JavaScript syntax checks", () => {
  assert.match(checkJavaScript, /assets\/fleet-command-brawl\.js/);
  assert.match(checkJavaScript, /edge-functions/);
  assert.match(checkJavaScript, /middleware\.js/);
  assert.match(checkJavaScript, /ignoredDirectories/);
});

test("one production manifest drives build and EdgeOne media verification", () => {
  assert.equal(media.heroAssets.length, 10);
  assert.equal(media.heroAssets.filter((file) => file.endsWith(".mp4")).length, 7);
  assert.equal(media.operationAssets.length, 12);
  for (const asset of media.heroAssets) {
    assert.ok(homepage.includes(asset));
    assert.ok(heroController.includes(asset));
  }
  for (const asset of media.operationAssets) assert.ok(homepage.includes(asset));
  assert.match(checkEdgeOne, /config\/production-media\.json/);
  assert.match(checkEdgeOne, /GVY_EDGEONE_ATTEMPTS/);
  assert.match(checkEdgeOne, /failures\.push/);
});

test("security headers authorize only the two intentional inline homepage scripts", () => {
  const globalRule = edgeone.headers.find((rule) => rule.source === "/*");
  const headers = new Map(globalRule.headers.map(({ key, value }) => [key, value]));
  assert.equal(headers.get("Strict-Transport-Security"), "max-age=15552000");
  assert.equal(headers.get("Permissions-Policy"), "camera=(), microphone=(), geolocation=()");
  const csp = headers.get("Content-Security-Policy");
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'self'/);
  assert.match(csp, /upgrade-insecure-requests/);

  const inlineScripts = [...homepage.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => `'sha256-${createHash("sha256").update(match[1]).digest("base64")}'`);
  assert.equal(inlineScripts.length, 2);
  inlineScripts.forEach((hash) => assert.ok(csp.includes(hash), `CSP is missing ${hash}`));
});

test("EdgeOne middleware upgrades HTTP without changing HTTPS requests", () => {
  const redirectResult = middleware({
    request: new Request("http://www.gvyvoyagers.vip/gallery?x=1"),
    redirect: (url, status) => ({ url, status }),
    next: () => ({ next: true }),
  });
  assert.deepEqual(redirectResult, {
    url: "https://www.gvyvoyagers.vip/gallery?x=1",
    status: 308,
  });

  const nextResult = middleware({
    request: new Request("https://www.gvyvoyagers.vip/"),
    redirect: () => ({ redirected: true }),
    next: () => ({ next: true }),
  });
  assert.deepEqual(nextResult, { next: true });
});

test("EdgeOne catch-all returns the branded document with a real 404 status", async () => {
  const response = await notFoundHandler({
    request: new Request("https://www.gvyvoyagers.vip/unknown/route"),
  });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(await response.text(), notFoundPage);
  assert.match(notFoundPage, /航线未找到 \| 星远 GVY/);
  assert.doesNotMatch(notFoundPage, /星际远航者/);
});

test("production monitor entry points start with only the workflow's sparse checkout", () => {
  const sparseFiles = monitorWorkflow.match(/sparse-checkout: \|\n([\s\S]*?)\n\s+sparse-checkout-cone-mode:/)?.[1];
  assert.ok(sparseFiles, "Monitor checkout must declare its source inputs");
  const inputs = sparseFiles.trim().split("\n").map(line => line.trim());
  for (const file of [".node-version", ".nvmrc", "edgeone.json", "package.json", "package-lock.json"]) {
    assert.ok(inputs.includes("/" + file), `Node guard input missing: ${file}`);
  }
  const readFlags = inputs.map(path => `--allow-fs-read=${fileURLToPath(new URL("." + path, root))}`);
  // Stop on the first fetch. An import error or an early return must not pass.
  const reachedFetch = 42;
  for (const entry of ["check-node", "monitor-production", "check-edgeone-media"]) {
    const result = spawnSync(process.execPath, [
      "--permission", ...readFlags, "--input-type=module", "-e",
      `globalThis.fetch = () => process.exit(${reachedFetch}); await import("./scripts/${entry}.mjs");`,
    ], { cwd: root, env: {}, encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, entry === "check-node" ? 0 : reachedFetch,
      `${entry} could not start from the monitor checkout: ${result.error || result.stderr}`);
  }
});

test("production incidents depend on the site, never the weekly member source or its status", () => {
  for (const outage of [false, true]) {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
      import tls from "node:tls";
      import { EventEmitter } from "node:events";
      const expiry = new Date(Date.now() + 365 * 86400000).toISOString();
      tls.connect = () => {
        const socket = new EventEmitter();
        queueMicrotask(() => socket.emit("secureConnect"));
        return Object.assign(socket, { setTimeout() {}, end() {}, getPeerCertificate: () => ({valid_to: expiry}) });
      };
      globalThis.fetch = async input => {
        const url = new URL(input);
        if (url.hostname === "data.iana.org") return Response.json({services: [[["vip"], ["https://rdap.test/"]]]});
        if (url.hostname === "rdap.test") return Response.json({events: [{eventAction: "expiration", eventDate: expiry}]});
        if (!/^(www\\.|lantu\\.|wikelo\\.)?gvyvoyagers\\.vip$/.test(url.hostname)) {
          console.log("unexpected dependency", url.hostname);
          return Response.json({schemaVersion: 1, success: false, error: "RSI page 1 HTTP 403", checkedAt: "2020-01-01"});
        }
        if (url.protocol === "http:") return Response.redirect("https://" + url.host, 308);
        const headers = {server: "EdgeOne", "content-type": "text/html", "strict-transport-security": "max-age=15552000",
          "content-security-policy": "default-src 'self'", "permissions-policy": "camera=()"};
        if (url.pathname !== "/") return new Response('ROUTE NOT FOUND / 404 <meta name="robots" content="noindex, nofollow">', {status: 404, headers});
        return new Response("星远舰队 星际公民蓝图查询 GVY 维科洛交易查询", {
          status: ${outage} && url.hostname === "www.gvyvoyagers.vip" ? 503 : 200, headers });
      };
      await import("./scripts/monitor-production.mjs");
    `], { cwd: root, env: { GITHUB_ACTIONS: "true", GVY_MONITOR_ATTEMPTS: "1" }, encoding: "utf8", timeout: 10000 });
    assert.doesNotMatch(result.stdout + result.stderr, /unexpected dependency|RSI|::warning/);
    assert.equal(result.status, outage ? 1 : 0, result.stderr);
    if (outage) assert.match(result.stderr, /Production monitor FAILED: www homepage/);
    else assert.match(result.stdout, /Production monitor passed/);
  }
});

test("scheduled production monitoring covers live pages, media and expiry alerts", () => {
  assert.match(packageJson.scripts["monitor:production"], /monitor-production\.mjs/);
  assert.match(monitorWorkflow, /cron:\s*"17 \*\/6 \* \* \*"/);
  assert.match(monitorWorkflow, /scripts\/monitor-production\.mjs/);
  assert.match(monitorWorkflow, /scripts\/check-edgeone-media\.mjs/);
  assert.match(
    monitorWorkflow,
    /name:\s*Check all active EdgeOne media[\s\S]*?if:\s*\$\{\{\s*always\(\)\s*\}\}/,
  );
  assert.match(monitorWorkflow, /node-version-file:\s*\.node-version/);
  assert.match(monitorWorkflow, /GVY production monitor failure/);
  assert.match(monitorWorkflow, /issues:\s*write/);
  assert.match(monitorScript, /https:\/\/data\.iana\.org\/rdap\/dns\.json/);
  assert.match(monitorScript, /registryBaseUrl/);
  assert.doesNotMatch(monitorScript, /rdap\.verisign\.com/);
  assert.match(monitorScript, /const requiredChecks =/);
  assert.match(monitorScript, /const advisoryChecks =/);
  assert.match(monitorScript, /checkNotFoundResponses/);
  assert.match(monitorScript, /ROUTE NOT FOUND \/ 404/);
  assert.match(monitorScript, /response\.status, 404/);
  assert.match(monitorScript, /data-hero-sequence/);
  assert.match(monitorScript, /marker: "星远舰队"/);
  assert.doesNotMatch(monitorScript, /marker: "星际远航者"/);
  assert.match(monitorScript, /www true 404/);
  assert.match(monitorScript, /apex true 404/);
  assert.match(monitorScript, /Independent child service unavailable/);
  assert.match(monitorScript, /GVY_MONITOR_ATTEMPTS \|\| 5/);
  assert.match(monitorScript, /Math\.min\(5_000 \* attempt, 20_000\)/);
});
