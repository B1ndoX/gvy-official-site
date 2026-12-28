import assert from "node:assert/strict";
import tls from "node:tls";
import { assertSyncHealth } from "./lib/rsi-members.mjs";

import {
  CERTIFICATE_CRITICAL_DAYS,
  CERTIFICATE_WARNING_DAYS,
  classifyCertificateLifetime,
} from "./monitor-certificate-policy.mjs";

const retries = Number(process.env.GVY_MONITOR_ATTEMPTS || 5);
const certificateWarningDays = Number(
  process.env.GVY_CERTIFICATE_WARNING_DAYS || CERTIFICATE_WARNING_DAYS,
);
const certificateCriticalDays = Number(
  process.env.GVY_MIN_CERTIFICATE_DAYS || CERTIFICATE_CRITICAL_DAYS,
);
const minimumDomainDays = Number(process.env.GVY_MIN_DOMAIN_DAYS || 180);

function wait(milliseconds) {
  return new Promise((resolveWait) => setTimeout(resolveWait, milliseconds));
}

async function withRetry(label, operation) {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      // EdgeOne can briefly return 502 while a deployment is switching over. Confirm
      // the outage across a wider window without masking a sustained failure.
      if (attempt < retries) await wait(Math.min(5_000 * attempt, 20_000));
    }
  }
  throw new Error(`${label} failed after ${retries} attempts: ${lastError?.message || lastError}`);
}

async function fetchResponse(url, init = {}) {
  return fetch(url, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
}

async function checkPage({ url, marker, requireSecurityHeaders = false }) {
  await withRetry(`${url} page check`, async () => {
    const response = await fetchResponse(`${url}?health-check=${Date.now()}`);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(response.headers.get("server") || "", /edgeone/i);
    assert.ok(html.includes(marker), `${url} is missing marker ${marker}`);
    if (requireSecurityHeaders) {
      assert.match(response.headers.get("strict-transport-security") || "", /max-age=15552000/);
      assert.match(response.headers.get("content-security-policy") || "", /default-src 'self'/);
      assert.match(response.headers.get("permissions-policy") || "", /camera=\(\)/);
    }
  });
}

async function checkHttpsRedirect(url) {
  await withRetry(`${url} HTTPS redirect`, async () => {
    const response = await fetchResponse(url, { redirect: "manual" });
    assert.ok([301, 308].includes(response.status), `${url} returned ${response.status}`);
    const location = new URL(response.headers.get("location"), url);
    assert.equal(location.protocol, "https:");
    assert.equal(location.host, new URL(url).host);
  });
}

async function checkNotFoundResponses(url) {
  await withRetry(`${url} 404 check`, async () => {
    const nonce = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const paths = [
      `route-not-found-${nonce}`,
      `assets/route-not-found-${nonce}.webp`,
    ];

    for (const path of paths) {
      const response = await fetchResponse(new URL(path, url));
      const body = await response.text();
      assert.equal(response.status, 404, `${path} returned ${response.status}`);
      assert.match(response.headers.get("server") || "", /edgeone/i);
      assert.match(response.headers.get("content-type") || "", /text\/html/i);
      assert.ok(body.includes("ROUTE NOT FOUND / 404"), `${path} did not use the branded 404 page`);
      assert.match(body, /name="robots" content="noindex, nofollow"/);
      assert.doesNotMatch(body, /data-hero-sequence/, `${path} fell back to the homepage`);
    }
  });
}

function readCertificate(host) {
  return new Promise((resolveCertificate, rejectCertificate) => {
    const socket = tls.connect({
      host,
      port: 443,
      servername: host,
      rejectUnauthorized: true,
    });
    socket.setTimeout(15_000);
    socket.once("secureConnect", () => {
      const certificate = socket.getPeerCertificate();
      socket.end();
      resolveCertificate(certificate);
    });
    socket.once("timeout", () => socket.destroy(new Error(`${host} TLS timeout`)));
    socket.once("error", rejectCertificate);
  });
}

async function checkCertificate(host) {
  const daysRemaining = await withRetry(`${host} certificate`, async () => {
    const certificate = await readCertificate(host);
    const expiresAt = Date.parse(certificate.valid_to);
    assert.ok(Number.isFinite(expiresAt), `${host} certificate has no valid expiry`);
    return (expiresAt - Date.now()) / 86_400_000;
  });

  const level = classifyCertificateLifetime(daysRemaining, {
    warningDays: certificateWarningDays,
    criticalDays: certificateCriticalDays,
  });
  const message = `${host} certificate expires in ${daysRemaining.toFixed(1)} days`;
  assert.notEqual(level, "critical", message);
  if (level === "warning") {
    console.warn(`Certificate renewal watch: ${message}`);
    if (process.env.GITHUB_ACTIONS === "true") {
      console.log(`::warning title=TLS certificate renewal watch::${message}`);
    }
  }
}

async function checkDomainRegistration() {
  await withRetry("gvyvoyagers.vip RDAP", async () => {
    const domain = "gvyvoyagers.vip";
    const topLevelDomain = domain.split(".").at(-1);
    const bootstrapResponse = await fetchResponse("https://data.iana.org/rdap/dns.json");
    assert.equal(bootstrapResponse.status, 200);
    const bootstrap = await bootstrapResponse.json();
    const service = bootstrap.services?.find(([domains]) => domains.includes(topLevelDomain));
    const registryBaseUrl = service?.[1]?.[0];
    assert.ok(registryBaseUrl, `IANA has no RDAP service for .${topLevelDomain}`);
    const response = await fetchResponse(new URL(`domain/${domain}`, registryBaseUrl));
    assert.equal(response.status, 200);
    const record = await response.json();
    const expiryEvent = record.events?.find((event) => event.eventAction === "expiration");
    const expiresAt = Date.parse(expiryEvent?.eventDate || "");
    assert.ok(Number.isFinite(expiresAt), `${domain} expiry is unavailable`);
    const daysRemaining = (expiresAt - Date.now()) / 86_400_000;
    assert.ok(daysRemaining >= minimumDomainDays, `domain expires in ${daysRemaining.toFixed(1)} days`);
  });
}

async function readSyncRecord(path, accept, label) {
  return withRetry(label, async () => {
    const response = await fetchResponse(`https://api.github.com/repos/B1ndoX/gvy-official-site/${path}`, {
      headers: { Accept: accept,
        ...(process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) },
    });
    assert.equal(response.status, 200, `${label} unavailable`);
    return response.json();
  });
}

async function checkMemberSync() {
  // Retry each GitHub read independently. A recorded failure remains an incident.
  const status = await readSyncRecord("contents/config/rsi-members-status.json?ref=automation%2Frsi-members-state",
    "application/vnd.github.raw+json", "RSI sync health record");
  assertSyncHealth(status);
  const workflow = await readSyncRecord("actions/workflows/rsi-members.yml",
    "application/vnd.github+json", "RSI workflow");
  assert.equal(workflow.state, "active", "weekly RSI workflow is disabled");
}

const requiredChecks = [
  ["www homepage", () => checkPage({ url: "https://www.gvyvoyagers.vip/", marker: "星远舰队", requireSecurityHeaders: true })],
  ["apex homepage", () => checkPage({ url: "https://gvyvoyagers.vip/", marker: "星远舰队", requireSecurityHeaders: true })],
  ["www forced HTTPS", () => checkHttpsRedirect("http://www.gvyvoyagers.vip/")],
  ["apex forced HTTPS", () => checkHttpsRedirect("http://gvyvoyagers.vip/")],
  ["www true 404", () => checkNotFoundResponses("https://www.gvyvoyagers.vip/")],
  ["apex true 404", () => checkNotFoundResponses("https://gvyvoyagers.vip/")],
  ...["www.gvyvoyagers.vip", "gvyvoyagers.vip"]
    .map((host) => [`${host} TLS`, () => checkCertificate(host)]),
  ["domain registration", checkDomainRegistration],
  ["weekly RSI member sync", checkMemberSync],
];

// Child services are independently maintained and may be under maintenance while the
// official site is healthy. Observe them here, but never turn their downtime into an
// official-site incident or trigger changes in those projects.
const advisoryChecks = [
  ["blueprint service", () => checkPage({ url: "https://lantu.gvyvoyagers.vip/", marker: "星际公民蓝图查询" })],
  ["Wikelo service", () => checkPage({ url: "https://wikelo.gvyvoyagers.vip/", marker: "GVY 维科洛交易查询" })],
  ...["lantu.gvyvoyagers.vip", "wikelo.gvyvoyagers.vip"]
    .map((host) => [`${host} TLS`, () => checkCertificate(host)]),
];

const failures = [];
for (const [label, check] of requiredChecks) {
  try {
    await check();
    console.log(`Production monitor OK: ${label}`);
  } catch (error) {
    failures.push(`${label}: ${error.message}`);
    console.error(`Production monitor FAILED: ${label}: ${error.message}`);
  }
}

const advisories = [];
for (const [label, check] of advisoryChecks) {
  try {
    await check();
    console.log(`Child service observer OK: ${label}`);
  } catch (error) {
    const message = `${label}: ${error.message}`;
    advisories.push(message);
    console.warn(`Child service observer WARNING: ${message}`);
    if (process.env.GITHUB_ACTIONS === "true") {
      console.log(`::warning title=Independent child service unavailable::${message}`);
    }
  }
}

assert.equal(
  failures.length,
  0,
  `Production monitor failed for ${failures.length}/${requiredChecks.length} required checks:\n${failures.join("\n")}`,
);
console.log(`Production monitor passed: ${requiredChecks.length} required checks.`);
console.log(`Child service observer completed: ${advisoryChecks.length - advisories.length}/${advisoryChecks.length} available.`);
