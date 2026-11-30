import { spawn } from "node:child_process";

export interface WindowInfo {
  pid: number;
  processName: string;
  title: string;
  handle: number;
}

function run(command: string, args: string[]): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout, stderr, exitCode: code ?? -1 }));
  });
}

/** List top-level windows (processes with a main window handle). */
export async function listWindows(): Promise<WindowInfo[]> {
  const script = "$w = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object Id, ProcessName, MainWindowTitle, MainWindowHandle); if ($w.Count -eq 0) { Write-Output '[]' } else { $w | ConvertTo-Json -Compress | Write-Output }";
  const res = await run("powershell.exe", ["-NoProfile", "-Command", script]);
  if (res.exitCode !== 0) {
    throw new Error(`winwm: failed to list windows: ${res.stderr}`);
  }
  const parsed = JSON.parse(res.stdout.trim() || "[]");
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  return arr.map((e: Record<string, unknown>) => ({
    pid: Number(e.Id ?? 0),
    processName: String(e.ProcessName ?? ""),
    title: String(e.MainWindowTitle ?? ""),
    handle: Number(e.MainWindowHandle ?? 0),
  }));
}

/** Focus a window by handle via user32 SetForegroundWindow. */
export async function focusWindow(handle: number): Promise<void> {
  const script = "if (-not ('Wm' -as [type])) { Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class Wm { [DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h); }' }; [Wm]::SetForegroundWindow([IntPtr]" + handle + ") | Out-Null";
  const res = await run("powershell.exe", ["-NoProfile", "-Command", script]);
  if (res.exitCode !== 0) {
    throw new Error(`winwm: failed to focus ${handle}: ${res.stderr}`);
  }
}

/** Move/resize a window by handle via user32 SetWindowPos. */
export async function moveWindow(handle: number, x: number, y: number, width: number, height: number): Promise<void> {
  const script = "if (-not ('Wm' -as [type])) { Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class Wm { [DllImport(\"user32.dll\")] public static extern bool SetWindowPos(IntPtr h, IntPtr hAfter, int x, int y, int cx, int cy, uint flags); [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int cmd); }' }; [Wm]::ShowWindow([IntPtr]" + handle + ", 9) | Out-Null; [Wm]::SetWindowPos([IntPtr]" + handle + ", [IntPtr]::Zero, " + x + ", " + y + ", " + width + ", " + height + ", 0x0040) | Out-Null";
  const res = await run("powershell.exe", ["-NoProfile", "-Command", script]);
  if (res.exitCode !== 0) {
    throw new Error(`winwm: failed to move ${handle}: ${res.stderr}`);
  }
}

/** Close a window by PID via Stop-Process. */
export async function closeWindow(pid: number): Promise<void> {
  const res = await run("powershell.exe", ["-NoProfile", "-Command", "Stop-Process -Id " + pid + " -Force -ErrorAction SilentlyContinue"]);
  if (res.exitCode !== 0) {
    throw new Error(`winwm: failed to close ${pid}: ${res.stderr}`);
  }
}
