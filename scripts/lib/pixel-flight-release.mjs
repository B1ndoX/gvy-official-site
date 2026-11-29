import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { digests } from "./ship-battle-release.mjs";

export async function pixelSources(game) {
  const result = {};
  for (const path of ["src", "index.html", "package.json", "package-lock.json", "vite.config.js"]) {
    if (path === "src") {
      for (const [file, hash] of Object.entries(await digests(resolve(game, path)))) result[path + "/" + file] = hash;
    } else result[path] = createHash("sha256").update(await readFile(resolve(game, path))).digest("hex");
  }
  return result;
}

export async function validatePixelFlight(root, output) {
  const game = resolve(root, "games/pixel-flight");
  const manifest = JSON.parse(await readFile(resolve(game, "runtime-manifest.json"), "utf8"));
  assert.equal(manifest.version, 1);
  assert.deepEqual(await pixelSources(game), manifest.sources, "Rebuild changed pixel flight sources");
  assert.deepEqual(await digests(resolve(game, "runtime")), manifest.runtime, "Pixel flight runtime changed");
  if (output) assert.deepEqual(await digests(resolve(output, "games/pixel-flight")), manifest.runtime);
}
