// Serve the archived files to Chromium in memory. Never contact an external service.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { chromium, expect } from "@playwright/test";

const out = process.argv[2];
const archive = join(out, "candidate.tar.gz");
const record = JSON.parse(readFileSync(join(out, "candidate.json")));
assert.deepEqual(record, {
  schema: 1,
  repository: process.env.GITHUB_REPOSITORY,
  source_ref: "refs/heads/dev",
  commit: process.env.GITHUB_SHA,
  artifact_sha256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
  gate: "staging",
  run_id: process.env.GITHUB_RUN_ID,
  run_attempt: process.env.GITHUB_RUN_ATTEMPT,
});

const root = mkdtempSync(join(tmpdir(), "candidate-"));
const origin = "http://127.0.0.1";
let browser;
try {
  execFileSync("tar", ["-xzf", archive, "-C", root]);
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const page = await browser.newPage({ serviceWorkers: "block", locale: "en-US" });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const path = resolve(root, "." + decodeURIComponent(url.pathname) + (url.pathname.endsWith("/") ? "index.html" : ""));
    if (!path.startsWith(root + sep) || !existsSync(path)) return route.fulfill({ status: 404 });
    return route.fulfill({ path });
  });
  await page.goto(origin + "/");
  await expect(page.getByRole("main")).toBeVisible();
  await page.locator(".toolsMenu > summary").click();
  await expect(page.getByRole("region", { name: "Demo actions" })).toBeVisible();
} finally {
  await browser?.close();
  rmSync(root, { recursive: true, force: true });
}
