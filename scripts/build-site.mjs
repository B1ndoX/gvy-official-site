import { cp, copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fingerprintAssets } from "./fingerprint-assets.mjs";
import { validateShipRelease, digests } from "./lib/ship-battle-release.mjs";
import {shipGameCacheWorker} from './lib/ship-game-cache.mjs';
import { validatePixelFlight } from "./lib/pixel-flight-release.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(root, "dist");
const productionMedia = JSON.parse(
  await readFile(resolve(root, "config/production-media.json"), "utf8"),
);

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

for (const file of ["index.html", "404.html", "member-brawl.html", "site.webmanifest", "robots.txt", "sitemap.xml", "sogousiteverification.txt"]) {
  await copyFile(resolve(root, file), resolve(output, file));
}

const activeHeroAssets = new Set(productionMedia.heroAssets);
const deployableOperationAssets = new Set([
  ...productionMedia.operationAssets,
  ...(productionMedia.compatibilityOperationAssets || []),
]);

const excludedProductionDirectories = [
  "assets/gallery/thumbs",
  "assets/gallery/originals",
];

function isExcludedProductionAsset(source) {
  const relativeSource = source.slice(root.length + 1).replaceAll("\\", "/");
  return excludedProductionDirectories.some(
    (directory) => relativeSource === directory || relativeSource.startsWith(`${directory}/`),
  );
}

await cp(resolve(root, "assets"), resolve(output, "assets"), {
  recursive: true,
  filter(source) {
    if (isExcludedProductionAsset(source)) return false;
    const inVersionedHeroDirectory = dirname(source).endsWith("assets/hero-random/v2");
    if (inVersionedHeroDirectory && !activeHeroAssets.has(basename(source))) return false;
    if (source.includes("assets/operations-motion/v1")) return false;
    const inActiveOperationDirectory = dirname(source).endsWith("assets/operations-motion/v2");
    return !inActiveOperationDirectory || deployableOperationAssets.has(basename(source));
  },
});

const vendorOutput = resolve(output, "assets/vendor");
await mkdir(vendorOutput, { recursive: true });
await copyFile(
  resolve(root, "node_modules/gsap/dist/gsap.min.js"),
  resolve(output, "assets/vendor/gsap.min.js"),
);
await copyFile(
  resolve(root, "node_modules/gsap/dist/ScrollTrigger.min.js"),
  resolve(output, "assets/vendor/ScrollTrigger.min.js"),
);

// Vite's Node 24 build is reproducible in CI. The cloud build copies the
// verified runtime and original public assets without installing a second app.
await validateShipRelease(root);
const shipOutput = resolve(output, "games/ship-battle");
await cp(resolve(root, "games/ship-battle/public"), shipOutput, {
  recursive: true,
  filter: (source) => !["embed-example.html", "popup-preview.html"].includes(basename(source)),
});
await cp(resolve(root, "games/ship-battle/runtime"), shipOutput, { recursive: true });
await writeFile(resolve(shipOutput,'cache-worker.js'),await shipGameCacheWorker(await digests(shipOutput)));

await validatePixelFlight(root);
await cp(resolve(root, "games/pixel-flight/runtime"), resolve(output, "games/pixel-flight"), { recursive: true });

await fingerprintAssets(output);
