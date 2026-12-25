import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isManagedGalleryOnlyChange } from "../../tools/gallery-publisher/lib/gallery-html.mjs";

export const REQUIRED_CHECKS = ["Deployable site on Node 24", "Affected tools and browser checks on Node 24"];
export const BROWSER_SUITES = {
  ship: ["fleet-game-hub.spec.js", "ship-release-entry.spec.js"],
  arena: ["arena-events.spec.js", "arena-feedback.spec.js", "arena-interface-scale.spec.js", "arena-map.spec.js", "arena-upgrade.spec.js", "arena-weapons.spec.js", "arena-window.spec.js"],
  hangar: ["executive-hangar.spec.js"],
  flight: ["pixel-flight.spec.js", "flight-touch-layout.spec.js", "game-landscape.spec.js", "fleet-game-hub.spec.js"],
  gallery: ["archive-interaction.spec.js"],
  previews: ["game-card-previews.spec.js"],
  hub: ["arena-window.spec.js", "fleet-game-hub.spec.js", "ship-release-entry.spec.js", "game-landscape.spec.js", "pixel-flight.spec.js", "flight-touch-layout.spec.js", "game-card-previews.spec.js", "production-smoke.spec.js"],
  media: ["production-smoke.spec.js", "video-playback.spec.js"],
};
const knownSuites = new Set(Object.values(BROWSER_SUITES).flat());
const documentation = (path) => /^(?:README|ARCHITECTURE|OPERATIONS|CHANGELOG|上下文)\.md$/.test(path) || /^games\/ship-battle\/(?:README\.md|docs\/.*\.md)$/.test(path);

// Keep all markup except the six local media references and poster dimensions
// byte-for-byte. Unknown cards, duplicate slots and malformed tags fail closed.
function cardTemplate(html) {
  const slots = [];
  const fixed = html
    .replace(/<img data-game-preview="(members|ships|flight)" data-src="\.?\/assets\/game-previews\/[\w-]+\.webp" width="[1-9]\d{0,3}" height="[1-9]\d{0,3}"(?= )/g,
      (_, card) => { slots.push("img:" + card); return "<img:" + card; })
    .replace(/<video data-game-teaser="(members|ships|flight)" data-src="\.?\/assets\/game-previews\/[\w-]+\.webm"(?= )/g,
      (_, card) => { slots.push("video:" + card); return "<video:" + card; });
  return slots.length === 6 && new Set(slots).size === 6 ? fixed : null;
}

export function isCardPreviewOnlyChange(before, after) {
  const original = cardTemplate(before);
  return before !== after && original !== null && original === cardTemplate(after);
}

// Read only the shared files actually changed. All comparisons are between
// committed blobs; never trust a PR label, checkout edits or a workflow input.
function mediaTemplate(html) {
  const slots = [];
  const mask = source => { slots.push(source); return "__GVY_MEDIA_SLOT__"; };
  const template = html.replace(/const mediaOptions = \[([\s\S]*?)\];/, (source, list) => {
    // Accept only the current static record format, never evaluate candidate JS.
    const fields = {
      video: "1080p", videoMobile: "mobile-720p", videoLarge: "1440p", poster: "poster(?:-1440p)?",
    };
    const ids = new Set();
    const rest = list.replace(/\{\s*id: "(\d{2})",([^{}]+)\},/g, (row, id, entries) => {
      if (ids.has(id)) return row;
      ids.add(id);
      let pending = entries.trim();
      for (const [name, tier] of Object.entries(fields)) {
        if (name === "videoLarge" && !pending.startsWith("videoLarge:")) continue;
        const ext = name === "poster" ? "webp" : "mp4";
        const pattern = new RegExp('^' + name + ': "\\./assets/hero-random/v2/fleet-hero-' + id + '-' + tier + '-v\\d+\\.' + ext + '\\?v=[\\w-]+",\\s*');
        if (!pattern.test(pending)) return row;
        pending = pending.replace(pattern, "");
      }
      return pending;
    });
    return ids.size && !rest.trim() ? mask(source) : source;
  }).replace(/const cacheKey = "gvy-command-hero-video:v\d+";/g, mask)
    .replace(/(data-src-(?:mobile|compact|wide)="\.\/assets\/operations-motion\/v2\/(?:combat|industry|logistics|exploration)-(?:mobile-1280|1920|2560)-v)(\d+)\.mp4"/g, (source, prefix, version) => prefix + mask(version) + '.mp4"');
  return { template, slots };
}

function bootstrapHash(html) {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  return "'sha256-" + createHash("sha256").update(script).digest("base64") + "'";
}

// Compare the game selector separately, retaining all media attributes outside
// the proven URL/size slots and the entire iframe contract.
function hubParts(html) {
  if (html.split("data-member-brawl-dialog").length !== 2) return null;
  const dialogs = [...html.matchAll(/<dialog class="member-brawl-dialog" data-member-brawl-dialog [^>]+>([\s\S]*?)<\/dialog>/g)];
  if (dialogs.length !== 1) return null;
  const content = dialogs[0][1];
  if (/<\/?(?:script|style|link|base|dialog|object|embed|meta|form)\b|<!--|[\s/](?:on\w+|style|srcset|action|formaction)\s*=|(?:javascript|data|https?):|assets\/gallery\/|data-archive-/i.test(content)) return null;
  if ((content.match(/<iframe\b/gi) || []).length !== 1 || /\bhref\s*=(?!"\/")/i.test(content)) return null;
  const normalized = cardTemplate(content);
  if (!normalized) return null;
  if (/<(?:video|img)\s/i.test(normalized.replace(/<img src="\.\/assets\/gvy-logo-hq\.png(?:\?v=[a-f0-9]+)?" alt="" width="28" height="28" \/>/g, ""))) return null;
  const fixed = normalized.match(/<(?:img:|video:|iframe\b)[^>]*>/gi);
  const cards = content.match(/data-game-card="[^"]*"/g);
  if (fixed?.length !== 7 || cards?.length !== 3) return null;
  return { content, fixed: JSON.stringify([fixed, cards]) };
}

function homepageChange(before, after) {
  if (isCardPreviewOnlyChange(before, after)) return { previewOnly: true };
  if (before.includes("__GVY_MEDIA_SLOT__") || after.includes("__GVY_MEDIA_SLOT__")) return {};
  const oldMedia = mediaTemplate(before), newMedia = mediaTemplate(after);
  if (oldMedia.slots.length !== newMedia.slots.length) return {};
  const video = JSON.stringify(oldMedia.slots) !== JSON.stringify(newMedia.slots);
  const left = oldMedia.template;
  let right = newMedia.template;
  const oldHub = hubParts(left), newHub = hubParts(right);
  const hub = oldHub && newHub && oldHub.fixed === newHub.fixed && oldHub.content !== newHub.content;
  if (hub) right = right.replace(newHub.content, () => oldHub.content);
  const managedGallery = left !== right && isManagedGalleryOnlyChange(left, right);
  if (left !== right && !managedGallery) return {};
  return { managedGallery, video, hub: Boolean(hub) };
}

// Ignore only complete local rules. Keep media queries, shared selectors,
// comments and the rest of the stylesheet byte-for-byte.
function localStyles(css, prefixes) {
  return css.replace(/(?<=^|[{}])([^{}]+)\{[^{}]*\}/g, (rule, selectors) => {
    if (/\/\*|\\|@|url\s*\(/i.test(rule)) return rule;
    const list = selectors.replace(/:is\((?::[\w-]+,\s*)*:[\w-]+\)/g, "").split(/[,~+]/);
    return prefixes.some(prefix => list.every(selector => prefix.test(selector.trim()))) ? "" : rule;
  });
}

export function proveContentChanges(paths, readPair) {
  let proof = {};
  if (paths.includes("index.html")) {
    const [before, after] = readPair("index.html");
    proof = homepageChange(before, after);
    if (proof.video && paths.includes("edgeone.json")) {
      const [oldConfig, newConfig] = readPair("edgeone.json");
      const previous = bootstrapHash(before), current = bootstrapHash(after);
      proof.mediaCsp = previous !== current && oldConfig.split(previous).length === 2 &&
        oldConfig.replace(previous, current) === newConfig;
    }
  }
  if (paths.includes("assets/cinematic-homepage.css")) {
    const [before, after] = readPair("assets/cinematic-homepage.css");
    const groups = { hub: /^\.(?:member-brawl|fleet-game)-/, gallery: /^\.archive-/, video: /^\.hero-/ };
    const sameExcept = prefixes => localStyles(before, prefixes) === localStyles(after, prefixes);
    if (before !== after && sameExcept(Object.values(groups))) {
      const areas = Object.keys(groups).filter(area =>
        !sameExcept(Object.values(groups).filter(prefix => prefix !== groups[area])));
      // Interleaved ordering changes can disappear when each group is masked.
      if (areas.length && sameExcept(areas.map(area => groups[area]))) proof.styles = areas;
    }
  }
  if (paths.includes("tests/homepage-contract.test.js")) {
    const [before, after] = readPair("tests/homepage-contract.test.js");
    const mask = text => text.replace(/(\["assets\/fleet-command(?:-brawl\.js|\.css)", ")[0-9a-f]{64}("])/g, "$1#$2");
    proof.arenaHashes = before !== after && mask(before) === mask(after);
  }
  if (proof.video && paths.includes("tests/durability-contract.test.js")) {
    const [before, after] = readPair("tests/durability-contract.test.js");
    const mask = text => text.replace(/(assert\.equal\(media\.heroAssets(?:\.filter\(\(file\) => file\.endsWith\("\.mp4"\)\))?\.length, )\d+(\);)/g, "$1#$2");
    proof.mediaCounts = before !== after && mask(before) === mask(after);
  }
  return proof;
}

export function validatePlan(plan) {
  assert.equal(plan.version, 1);
  assert.ok(["full", "affected", "docs", "verified-merge"].includes(plan.mode));
  for (const key of ["ship", "publisher", "media", "browser", "tools"]) assert.equal(typeof plan[key], "boolean", `invalid plan field: ${key}`);
  assert.ok(Array.isArray(plan.suites));
  assert.ok(plan.suites.every((suite) => suite === "all" || knownSuites.has(suite)), "unrecognized browser suite");
  assert.equal(plan.browser, plan.suites.length > 0);
  assert.equal(plan.tools, plan.ship || plan.publisher || plan.media || plan.browser);
  if (plan.mode === "full") {
    assert.ok(plan.ship && plan.publisher && plan.media && plan.tools);
    assert.deepEqual(plan.suites, ["all"]);
  } else assert.ok(!plan.suites.includes("all"));
  if (["docs", "verified-merge"].includes(plan.mode)) assert.equal(plan.tools, false);
  assert.equal(typeof plan.reason, "string");
  return plan;
}

export function verificationPlan(paths, { full = false, verifiedMerge = false, managedGallery = false, previewOnly = false, hub, video, styles, mediaCsp, mediaCounts, arenaHashes } = {}) {
  assert.ok(Array.isArray(paths) && paths.every((path) => typeof path === "string" && path && !path.startsWith("/") && !path.split("/").includes("..")), "invalid changed paths");
  const selected = new Set();
  const plan = { version: 1, mode: "affected", ship: false, publisher: false, media: false, browser: false, tools: false, suites: [], reason: "Tests selected from changed paths" };
  const all = (reason) => Object.assign(plan, { mode: "full", ship: true, publisher: true, media: true, suites: ["all"], reason });
  const suite = (name) => BROWSER_SUITES[name].forEach((file) => selected.add(file));
  const media = () => { plan.media = true; suite("media"); };
  if (full) all("Full verification requested, or no safe comparison is available");
  else if (verifiedMerge) Object.assign(plan, { mode: "verified-merge", reason: "The exact source tree already passed both required checks; rebuild and audit deployment output" });
  else if (!paths.length) all("Empty comparison is not evidence that verification can be skipped");
  else for (const path of paths) {
    if (documentation(path)) continue;
    if (path === "index.html" && (managedGallery || video || hub)) {
      if (managedGallery) { plan.publisher = true; suite("gallery"); }
      if (video) media();
      if (hub) suite("hub");
    }
    else if (path === "assets/cinematic-homepage.css" && styles?.length) {
      for (const area of styles) area === "video" ? media() : suite(area);
    }
    else if (path === "edgeone.json" && mediaCsp && video && paths.includes("index.html")) media();
    else if ((path === 'index.html' && previewOnly) || /^assets\/game-previews\/[\w-]+\.(?:webm|webp)$/.test(path)) suite("previews");
    else if (path === 'assets/js/game-card-previews.js') { suite("previews"); selected.add("fleet-game-hub.spec.js"); }
    else if (/^assets\/js\/executive-hangar-(?:clock|rules)\.js$/.test(path)) suite("hangar");
    else if (/^games\/pixel-flight\/(?:src\/|runtime\/|(?:runtime-manifest\.json|index\.html|audio-replacements\.json|THIRD_PARTY_NOTICES\.md)$)/.test(path) || /^(?:cloud-functions\/api\/flight-leaderboard|tests\/flight-leaderboard\.test)\.js$/.test(path)) suite("flight");
    else if (["assets/js/member-brawl-dialog.js", "tests/member-brawl-dialog.test.js", "tests/game-recovery.test.js"].includes(path)) suite("hub");
    else if (path.startsWith("games/ship-battle/")) { plan.ship = true; suite("ship"); }
    else if (/^(?:assets\/js\/fleet-members\.js|config\/rsi-member-source\.json|assets\/member-avatars\/[^/]+)$/.test(path)) { suite("ship"); selected.add("production-smoke.spec.js"); }
    else if ((path === "tests/homepage-contract.test.js" && arenaHashes) || /^(?:assets\/fleet-command-brawl\.js$|member-brawl\.html$|assets\/(?:member-brawl|member-arena|fleet-command)\.css$|assets\/arena\/|assets\/js\/member-arena-[\w-]+\.js$|tests\/member-arena-[\w-]+\.test\.js$)/.test(path)) { suite("arena"); suite("ship"); selected.add("production-smoke.spec.js"); }
    else if (path === 'tools/gallery-publisher/lib/gallery-html.mjs') all('The canonical gallery operations and CI scope proof changed');
    else if (path.startsWith("tools/gallery-publisher/")) { plan.publisher = true; suite("gallery"); }
    else if (/^(?:assets\/gallery\/|assets\/js\/archive-(?:carousel|lightbox)\.js$|tests\/archive-(?:carousel|lightbox)\.test\.js$)/.test(path)) suite("gallery");
    else if (/^(?:assets\/(?:hero-random|operations-motion)\/|assets\/js\/(?:hero-video-controller|operation-motion)\.js$|config\/production-media\.json$|tests\/(?:media-contract|hero-video-controller|operation-motion|operation-progress)\.test\.js$)/.test(path)) media();
    else if (path === "tests/homepage-contract.test.js" && video) media();
    else if (path === "tests/durability-contract.test.js" && mediaCounts) media();
    else if (path.startsWith("tests/e2e/") && knownSuites.has(path.slice("tests/e2e/".length))) {
      const name = path.slice("tests/e2e/".length); selected.add(name);
      if (BROWSER_SUITES.ship.includes(name) && name !== "fleet-game-hub.spec.js") plan.ship = true;
      if (BROWSER_SUITES.media.includes(name)) plan.media = true;
    } else all(`Shared, workflow, dependency or unclassified change: ${path}`);
  }
  if (plan.mode !== "full") plan.suites = [...selected].sort();
  if (plan.mode === "affected" && previewOnly) plan.reason += "; only card media references and poster dimensions changed in index.html";
  if (plan.mode === "affected" && managedGallery) plan.reason += "; verified gallery publisher operation";
  if (plan.mode === "affected" && video) plan.reason += "; verified homepage video data";
  if (plan.mode === "affected" && hub) plan.reason += "; verified game chooser";
  if (plan.mode === "affected" && styles) plan.reason += "; scoped styles: " + styles;
  if (plan.mode === "affected" && paths.every(documentation)) { plan.mode = "docs"; plan.reason = "Only known documentation changed; deployable site checks still run"; }
  plan.browser = plan.suites.length > 0;
  plan.tools = plan.ship || plan.publisher || plan.media || plan.browser;
  return validatePlan(plan);
}

export function hasPassedVerification({ candidate, sourceTree, targetTree, run, checks }) {
  return /^[a-f0-9]{40}$/.test(candidate || "") && sourceTree === targetTree && /^[a-f0-9]{40}$/.test(sourceTree || "") &&
    run?.head_sha === candidate && run.path === ".github/workflows/verify.yml" && run.conclusion === "success" &&
    ["pull_request", "workflow_dispatch", "push"].includes(run.event) && Number.isSafeInteger(run.check_suite_id) &&
    REQUIRED_CHECKS.every((name) => checks?.some((check) => check.name === name && check.head_sha === candidate &&
      check.app?.id === 15368 && check.check_suite?.id === run.check_suite_id && check.status === "completed" && check.conclusion === "success"));
}

export function validateGateResults(plan, results) {
  validatePlan(plan);
  assert.equal(results.plan, "success", "Scope calculation did not succeed");
  for (const [job, required] of [["game", plan.ship], ["gallery", plan.publisher], ["tools", plan.tools]]) {
    assert.ok(["success", "skipped"].includes(results[job]), `${job} failed, was cancelled, or has no result`);
    if (required) assert.equal(results[job], "success", `Required ${job} checks were not executed successfully`);
  }
}
