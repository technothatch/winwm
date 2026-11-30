# winwm

**Window management CLI/MCP for Windows (list/move/resize/focus/close) — ydotool for Windows.**

When an AI agent or automation needs to enumerate, focus, move, resize or close windows on Windows, there was no first-class tool.

`winwm` exposes window management operations via MCP and a CLI (user32 SetForegroundWindow/SetWindowPos + Get-Process).

## Install

```bash
npm install -g @technothatch/winwm
```

## MCP tools

- `list_windows` — list top-level windows.
- `focus_window` — focus a window by handle.
- `move_window` — move/resize a window by handle.
- `close_window` — close a window by PID.

## CLI

```bash
winwm list
winwm focus <handle>
winwm move <handle> <x> <y> <w> <h>
winwm close <pid>
```

## Development

```bash
npm install
npm run build
npm test
npm run test:e2e
```

## License

MIT
