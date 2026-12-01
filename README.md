# winwm

**Window management CLI/MCP for Windows (list/find/move/resize/focus/close) — ydotool for Windows.**

When an AI agent or automation needs to enumerate, focus, move, resize or close windows on Windows, there was no first-class tool.

`winwm` exposes window management over MCP and a CLI. Since v0.2.0 it enumerates via `EnumWindows` (not `Get-Process | MainWindowHandle`), works in physical pixels on mixed-DPI desktops, and reports what actually happened instead of assuming it worked.

## Install

```bash
npm install -g @technothatch/winwm
```

## MCP tools

- `list_windows` — enumerate windows: handle, pid, process, title, class, owner, minimized/maximized, physical-pixel rect, monitor index/device and scale.
- `find_windows` — filter by title, process name or window class substring.
- `list_monitors` — monitor bounds (negative x/y for monitors left of or above primary), work area, DPI and scale.
- `focus_window` — restore if minimized, then focus.
- `move_window` — move/resize by handle; returns the resulting rect and monitor.
- `close_window` — `WM_CLOSE` to that window (or `force: true` to terminate the process).

## CLI

```bash
winwm list [--all]
winwm find <substring>
winwm monitors
winwm focus <handle>
winwm move <handle> <x> <y> <w> <h>
winwm close <handle> [--force]
```

## How the sharp edges are handled

| Problem | What winwm does |
| --- | --- |
| Dialogs, owned windows, popups | Enumerates with `EnumWindows` instead of `Process.MainWindowHandle`, and reports the `owner` handle so you can pick a dialog deliberately. `--all` also includes hidden/tool windows. |
| Store (UWP) apps all look like `ApplicationFrameHost.exe` | Finds the hosted `Windows.UI.Core.CoreWindow` child and reports its process as `pid`, with the frame's pid as `hostPid`; the frame handle is what you move/focus/capture. |
| Negative coordinates (monitor above/left of primary) | No clamping: `SetWindowPos` gets the coordinates verbatim, and `list_monitors` gives you the virtual-screen geometry to target. |
| Mixed display scaling | The helper process is per-monitor DPI aware v2, so rects and `SetWindowPos` are in physical pixels; each window/monitor reports its `scale`. |
| Minimized windows | `focus`/`move` restore first (`ShowWindow(SW_RESTORE)`) and report `restored: true`. |
| `SetForegroundWindow` refused by the foreground lock | Attaches thread input for the duration of the call, retries with `SwitchToThisWindow`, and returns `ok: false` if the OS still refuses instead of pretending it worked. |
| Killing a "window" kills unrelated windows | `close` posts `WM_CLOSE` to one window; only `force` terminates the process. |

Still not covered: **menus and context menus are not windows** (they are `HMENU`s) and cannot be enumerated this way — they need UI Automation. Enumeration also cannot see windows in another session or on the secure desktop.

## Development

```bash
npm install
npm run build
npm test
npm run test:e2e   # starts Notepad, moves it to (-200,40), focuses and closes it
```

The native layer is a PowerShell + C# shim embedded in `src/native.ts` (written to a temp file at runtime), so the published package only needs `dist/`.

## License

MIT
