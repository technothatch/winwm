import { execFileSync } from "node:child_process";
import { spawn } from "node:child_process";

// End-to-end on a real desktop: start Notepad, then enumerate, move (including
// a negative coordinate), focus and close it through the CLI.
const cli = (args) => execFileSync("node", ["dist/cli.js", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const notepad = spawn("notepad.exe", [], { stdio: "ignore", detached: true });
let handle = 0;
for (let i = 0; i < 40; i += 1) {
  const windows = JSON.parse(cli(["list"]));
  const found = windows.find((w) => w.processName.toLowerCase() === "notepad" && w.title.length > 0);
  if (found) {
    handle = found.handle;
    break;
  }
  execFileSync("powershell.exe", ["-NoProfile", "-Command", "Start-Sleep -Milliseconds 250"], { stdio: "ignore" });
}
if (!handle) throw new Error("E2E FAIL: could not find Notepad window");

const moved = JSON.parse(cli(["move", String(handle), "-200", "40", "640", "400"]).replace(/^winwm: moved \d+ -> /, ""));
if (moved.x !== -200 || moved.width < 600 || moved.height < 350) {
  throw new Error(`E2E FAIL: unexpected move result ${JSON.stringify(moved)}`);
}

const focus = JSON.parse(cli(["focus", String(handle)]).replace(/^winwm: focused \d+ /, ""));
if (focus.ok !== true) throw new Error(`E2E FAIL: focus refused ${JSON.stringify(focus)}`);

const monitors = JSON.parse(cli(["monitors"]));
if (!Array.isArray(monitors) || monitors.length === 0 || typeof monitors[0].scale !== "number") {
  throw new Error(`E2E FAIL: monitors ${JSON.stringify(monitors)}`);
}

cli(["close", String(handle)]);
let closed = false;
for (let i = 0; i < 40; i += 1) {
  const windows = JSON.parse(cli(["list"]));
  if (!windows.some((w) => w.handle === handle)) {
    closed = true;
    break;
  }
  execFileSync("powershell.exe", ["-NoProfile", "-Command", "Start-Sleep -Milliseconds 250"], { stdio: "ignore" });
}
try { process.kill(notepad.pid); } catch { /* already gone */ }
if (!closed) throw new Error("E2E FAIL: WM_CLOSE did not remove the window");

console.log("E2E OK: winwm list/move(-200,40)/focus/monitors/close verified against Notepad");
