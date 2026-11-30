import { execFileSync } from "node:child_process";

// End-to-end: list top-level windows (should find at least one on a real desktop).
const out = execFileSync(
  "node",
  ["dist/cli.js", "list"],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
if (!out.includes("winwm:")) {
  throw new Error(`unexpected output: ${out}`);
}

console.log("E2E OK: winwm list ran");
