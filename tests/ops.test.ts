import { describe, it, expect, vi, beforeEach } from "vitest";

const spawnMock = vi.fn();

vi.mock("node:child_process", () => ({
  spawn: (...args: unknown[]) => spawnMock(...args),
}));

import { closeWindow, findWindows, focusWindow, listMonitors, listWindows, moveWindow } from "../src/ops.js";

function makeFakeChild(opts: { stdout: string; stderr: string; exitCode: number }) {
  const listeners: Record<string, (...args: unknown[]) => void> = {};
  const child: unknown = {
    stdout: {
      on: (_ev: string, cb: (d: Buffer) => void) => cb(Buffer.from(opts.stdout, "utf8")),
    },
    stderr: {
      on: (_ev: string, cb: (d: Buffer) => void) => cb(Buffer.from(opts.stderr, "utf8")),
    },
    kill: vi.fn(),
    on: (ev: string, cb: (...args: unknown[]) => void) => {
      listeners[ev] = cb;
    },
    stdin: { write: vi.fn(), end: vi.fn() },
  };
  queueMicrotask(() => {
    listeners["close"]?.(opts.exitCode);
  });
  return child;
}

function reply(payload: unknown, exitCode = 0) {
  return makeFakeChild({
    stdout: typeof payload === "string" ? payload : JSON.stringify(payload),
    stderr: "",
    exitCode,
  });
}

function lastArgs(): string[] {
  const call = spawnMock.mock.calls.at(-1) as unknown[];
  return call[1] as string[];
}

const windowJson = [
  {
    handle: 1234,
    pid: 400,
    hostPid: 0,
    processName: "explorer",
    hostProcessName: "",
    title: "File Explorer",
    className: "CabinetWClass",
    owner: 0,
    visible: true,
    minimized: false,
    maximized: false,
    x: -1920,
    y: 0,
    width: 1920,
    height: 1040,
    monitorIndex: 1,
    monitorDevice: "\\\\.\\DISPLAY2",
    scale: 1.25,
  },
];

describe("winwm ops", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("listWindows parses rich window info including negative coordinates", async () => {
    spawnMock.mockImplementation(() => reply(windowJson));
    const windows = await listWindows();
    expect(windows).toHaveLength(1);
    expect(windows[0].handle).toBe(1234);
    expect(windows[0].title).toBe("File Explorer");
    expect(windows[0].x).toBe(-1920);
    expect(windows[0].monitorIndex).toBe(1);
  });

  it("listWindows passes -All for hidden/tool/cloaked windows", async () => {
    spawnMock.mockImplementation(() => reply([]));
    await listWindows({ includeAll: true });
    expect(lastArgs()).toContain("-All");
    expect(spawnMock).toHaveBeenCalledWith("powershell.exe", expect.arrayContaining(["-NoProfile", "-File"]), expect.anything());
  });

  it("listWindows returns empty array for empty output", async () => {
    spawnMock.mockImplementation(() => reply([]));
    await expect(listWindows()).resolves.toHaveLength(0);
  });

  it("listMonitors returns monitor geometry", async () => {
    spawnMock.mockImplementation(() =>
      reply([{ index: 0, device: "\\\\.\\DISPLAY1", primary: true, x: 0, y: 0, width: 2560, height: 1440, workX: 0, workY: 0, workWidth: 2560, workHeight: 1400, dpi: 120, scale: 1.25 }]),
    );
    const monitors = await listMonitors();
    expect(monitors[0].scale).toBe(1.25);
    expect(lastArgs()).toEqual(expect.arrayContaining(["monitors"]));
  });

  it("focusWindow returns the focus result", async () => {
    spawnMock.mockImplementation(() => reply({ ok: true, restored: true, attachedThreadInput: true }));
    const res = await focusWindow(1234);
    expect(res.ok).toBe(true);
    expect(lastArgs()).toEqual(expect.arrayContaining(["focus", "-Handle", "1234"]));
  });

  it("focusWindow throws when SetForegroundWindow was refused", async () => {
    spawnMock.mockImplementation(() => reply({ ok: false }));
    await expect(focusWindow(1234)).rejects.toThrow(/could not focus/);
  });

  it("moveWindow returns the resulting rect and monitor", async () => {
    spawnMock.mockImplementation(() =>
      reply({ ok: true, x: -1920, y: 0, width: 800, height: 600, monitorIndex: 1, monitorDevice: "\\\\.\\DISPLAY2", scale: 1.25 }),
    );
    const res = await moveWindow(1234, -1920, 0, 800, 600);
    expect(res.monitorIndex).toBe(1);
    expect(lastArgs()).toEqual(expect.arrayContaining(["-X", "-1920", "-Width", "800"]));
  });

  it("moveWindow throws on invalid handle", async () => {
    spawnMock.mockImplementation(() => reply({ ok: false, reason: "invalid handle" }));
    await expect(moveWindow(0, 0, 0, 100, 100)).rejects.toThrow(/could not move/);
  });

  it("closeWindow sends WM_CLOSE by default", async () => {
    spawnMock.mockImplementation(() => reply({ ok: true, method: "wm_close" }));
    const res = await closeWindow(1234);
    expect(res.method).toBe("wm_close");
    expect(lastArgs()).not.toContain("-Force");
  });

  it("closeWindow --force kills the owning process", async () => {
    spawnMock.mockImplementation(() => reply({ ok: true, method: "kill" }));
    const res = await closeWindow(1234, { force: true });
    expect(res.method).toBe("kill");
    expect(lastArgs()).toContain("-Force");
  });

  it("findWindows filters on title, process and class", async () => {
    spawnMock.mockImplementation(() => reply(windowJson));
    expect(await findWindows("explorer")).toHaveLength(1);
    expect(await findWindows("cabinet")).toHaveLength(1);
    expect(await findWindows("notepad")).toHaveLength(0);
  });

  it("surfaces powershell stderr on failure", async () => {
    spawnMock.mockImplementation(() => makeFakeChild({ stdout: "", stderr: "boom", exitCode: 1 }));
    await expect(listWindows()).rejects.toThrow(/list failed: boom/);
  });
});
