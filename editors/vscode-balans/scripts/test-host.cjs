"use strict";
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, readFileSync, existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const root = resolve(__dirname, "..");
const profile = mkdtempSync(join(tmpdir(), "balans-vscode-host-"));
try {
  const args = [
    "--user-data-dir", join(profile, "user"), "--extensions-dir", join(profile, "extensions"),
    "--disable-extensions", "--disable-gpu", "--skip-welcome", "--skip-release-notes",
    "--extensionDevelopmentPath=" + (process.env.BALANS_EXTENSION_DEV_PATH || root),
    "--extensionTestsPath=" + join(root, "tests", "host.cjs"),
    "--wait", "--verbose"
  ];
  const headless = process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
  const command = process.env.BALANS_CODE_BIN || "code";
  const receipt = join(profile, "receipt.txt");
  const result = spawnSync(headless ? "xvfb-run" : command,
    headless ? ["-a", command, ...args] : args,
    { encoding: "utf8", timeout: 120000, maxBuffer: 8 * 1024 * 1024, env: {...process.env, BALANS_HOST_TEST_RECEIPT: receipt} });
  if (result.error) console.error(result.error.message);
  if (result.status === 0 && existsSync(receipt)) {
    console.log(readFileSync(receipt, "utf8").trim());
  } else {
    console.error(String(result.stdout || "").slice(-4500));
    console.error(String(result.stderr || "").slice(-4500));
    console.error("VS Code host test receipt missing or runner failed.");
    process.exitCode = 1;
  }
} finally {
  rmSync(profile, { recursive: true, force: true });
}
