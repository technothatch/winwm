import { describe, it, expect, vi, beforeEach } from "vitest";

const spawnMock = vi.fn();

vi.mock("node:child_process", () => ({
  spawn: (...args: unknown[]) => spawnMock(...args),
}));

import { listWindows, focusWindow, moveWindow, closeWindow } from "../src/ops.js";

function makeFakeChild(opts: { stdout: string; stderr: string; exitCode: number }) {
  const listeners: Record<string, (...args: unknown[]) => void> = {};
  const child: unknown = {
    stdout: {
      on: (_ev: string, cb: (d: Buffer) => void) => cb(Buffer.from(opts.stdout, "utf8")),
    },
    stderr: {
      on: (_ev: string, cb: (d: Buffer) => void) => cb(Buffer.from(opts.stderr, "utf8")),
    },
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

describe("winwm ops", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("listWindows parses windows", async () => {
    spawnMock.mockImplementation(() =>
      makeFakeChild({
        stdout: '[{"Id":4,"ProcessName":"explorer","MainWindowTitle":"File Explorer","MainWindowHandle":1234}]',
        stderr: "",
        exitCode: 0,
      }),
    );
    const windows = await listWindows();
    expect(windows).toHaveLength(1);
    expect(windows[0]).toEqual({ pid: 4, processName: "explorer", title: "File Explorer", handle: 1234 });
  });

  it("listWindows returns empty array for empty output", async () => {
    spawnMock.mockImplementation(() => makeFakeChild({ stdout: "[]", stderr: "", exitCode: 0 }));
    const windows = await listWindows();
    expect(windows).toHaveLength(0);
  });

  it("focusWindow resolves on zero exit", async () => {
    spawnMock.mockImplementation(() => makeFakeChild({ stdout: "True", stderr: "", exitCode: 0 }));
    await expect(focusWindow(1234)).resolves.toBeUndefined();
  });

  it("moveWindow resolves on zero exit", async () => {
    spawnMock.mockImplementation(() => makeFakeChild({ stdout: "True", stderr: "", exitCode: 0 }));
    await expect(moveWindow(1234, 0, 0, 800, 600)).resolves.toBeUndefined();
  });

  it("closeWindow resolves on zero exit", async () => {
    spawnMock.mockImplementation(() => makeFakeChild({ stdout: "", stderr: "", exitCode: 0 }));
    await expect(closeWindow(4)).resolves.toBeUndefined();
  });
});
