import { cp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { digests } from "./lib/ship-battle-release.mjs";
import { pixelSources } from "./lib/pixel-flight-release.mjs";

const game = fileURLToPath(new URL("../games/pixel-flight/", import.meta.url));
const built = spawnSync("npm", ["run", "build"], { cwd: game, stdio: "inherit" });
if (built.status !== 0) process.exit(built.status || 1);
await rm(resolve(game, "runtime"), { recursive: true, force: true });
await cp(resolve(game, "dist"), resolve(game, "runtime"), { recursive: true });
await writeFile(resolve(game, "runtime-manifest.json"), JSON.stringify({
  version: 1,
  sources: await pixelSources(game),
  runtime: await digests(resolve(game, "runtime")),
}, null, 2) + "\n");
