import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WINWM_PS } from "./native.js";

export interface WindowInfo {
  handle: number;
  pid: number;
  hostPid: number;
  processName: string;
  hostProcessName: string;
  title: string;
  className: string;
  owner: number;
  visible: boolean;
  minimized: boolean;
  maximized: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  monitorIndex: number;
  monitorDevice: string;
  scale: number;
}

export interface MonitorInfo {
  index: number;
  device: string;
  primary: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  workX: number;
  workY: number;
  workWidth: number;
  workHeight: number;
  dpi: number;
  scale: number;
}

export interface FocusResult {
  ok: boolean;
  restored?: boolean;
  alreadyFocused?: boolean;
  attachedThreadInput?: boolean;
}

export interface MoveResult {
  ok: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  monitorIndex: number;
  monitorDevice: string;
  scale: number;
}

export interface CloseResult {
  ok: boolean;
  method: "wm_close" | "kill";
  reason?: string;
}

const DEFAULT_TIMEOUT_MS = 20_000;

let scriptPath: string | null = null;

async function ensureScript(): Promise<string> {
  if (scriptPath) return scriptPath;
  const dir = await mkdtemp(join(tmpdir(), "winwm-"));
  const file = join(dir, "winwm.ps1");
  await writeFile(file, WINWM_PS, "utf8");
  scriptPath = file;
  return file;
}

function run(args: string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<{ stdout: string; stderr: string; exitCode: number; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", args[0], ...args.slice(1)],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, exitCode: code ?? -1, timedOut });
    });
  });
}

async function call(args: string[], timeoutMs?: number): Promise<string> {
  const file = await ensureScript();
  const res = await run([file, ...args], timeoutMs);
  if (res.timedOut) {
    throw new Error(`winwm: powershell timed out after ${timeoutMs ?? DEFAULT_TIMEOUT_MS}ms`);
  }
  if (res.exitCode !== 0) {
    throw new Error(`winwm: ${args[0]} failed: ${(res.stderr || res.stdout).trim()}`);
  }
  const out = res.stdout.trim();
  if (!out) throw new Error(`winwm: ${args[0]} returned no output`);
  return out;
}

async function callJson<T>(args: string[], timeoutMs?: number): Promise<T> {
  const out = await call(args, timeoutMs);
  const line = out.split(/\r?\n/).filter((l) => l.trim().length > 0).pop() as string;
  try {
    return JSON.parse(line) as T;
  } catch {
    throw new Error(`winwm: could not parse output of ${args[0]}: ${line.slice(0, 200)}`);
  }
}

/**
 * Enumerate windows via EnumWindows. Unlike `Get-Process | MainWindowHandle`
 * this includes dialogs and owned windows, resolves UWP frames to the hosted
 * app process, keeps negative-coordinate (secondary monitor) geometry, and
 * filters DWM-cloaked windows.
 */
export async function listWindows(options: { includeAll?: boolean } = {}): Promise<WindowInfo[]> {
  const args = ["list"];
  if (options.includeAll) args.push("-All");
  return callJson<WindowInfo[]>(args);
}

export async function listMonitors(): Promise<MonitorInfo[]> {
  return callJson<MonitorInfo[]>(["monitors"]);
}

/**
 * Focus a window. Restores minimized windows, then attaches to the foreground
 * thread for the duration of the call so `SetForegroundWindow` is not refused
 * by the foreground lock, with `SwitchToThisWindow` as a fallback.
 */
export async function focusWindow(handle: number): Promise<FocusResult> {
  const res = await callJson<FocusResult>(["focus", "-Handle", String(handle)]);
  if (!res.ok) {
    throw new Error(`winwm: could not focus window ${handle} (foreground lock or invalid handle)`);
  }
  return res;
}

/**
 * Move/resize a window in virtual-screen coordinates (physical pixels, so
 * negative x/y are valid for monitors left of or above the primary one).
 */
export async function moveWindow(handle: number, x: number, y: number, width: number, height: number): Promise<MoveResult> {
  const res = await callJson<MoveResult>([
    "move",
    "-Handle", String(handle),
    "-X", String(Math.round(x)),
    "-Y", String(Math.round(y)),
    "-Width", String(Math.round(width)),
    "-Height", String(Math.round(height)),
  ]);
  if (!res.ok) {
    throw new Error(`winwm: could not move window ${handle} to ${x},${y} ${width}x${height}`);
  }
  return res;
}

/**
 * Close a window. Default is a graceful WM_CLOSE to that window ("close this
 * window"); `force` terminates the owning process instead.
 */
export async function closeWindow(handle: number, options: { force?: boolean } = {}): Promise<CloseResult> {
  const args = ["close", "-Handle", String(handle)];
  if (options.force) args.push("-Force");
  const res = await callJson<CloseResult>(args);
  if (!res.ok) {
    throw new Error(`winwm: could not close window ${handle}: ${res.reason ?? "unknown error"}`);
  }
  return res;
}

/** Find windows by title/process substring. Case-insensitive. */
export async function findWindows(query: string, options: { includeAll?: boolean } = {}): Promise<WindowInfo[]> {
  const needle = query.toLowerCase();
  const windows = await listWindows(options);
  return windows.filter(
    (w) => w.title.toLowerCase().includes(needle) || w.processName.toLowerCase().includes(needle) || w.className.toLowerCase().includes(needle),
  );
}
