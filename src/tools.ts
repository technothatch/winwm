import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { closeWindow, findWindows, focusWindow, listMonitors, listWindows, moveWindow } from "./ops.js";

export function registerWindowTools(server: McpServer): void {
  server.tool(
    "list_windows",
    "List top-level windows: handle, pid, process, title, class, owner, minimized/maximized state, physical-pixel rect, monitor index and scale. Includes dialogs, owned windows and UWP frames (resolved to the hosted app); filters DWM-cloaked windows.",
    { includeAll: z.boolean().optional().describe("Also include hidden, tool and cloaked windows.") },
    async ({ includeAll }) => {
      const windows = await listWindows({ includeAll });
      return {
        content: [
          { type: "text", text: `winwm: ${windows.length} windows` },
          { type: "text", text: JSON.stringify(windows, null, 2) },
        ],
      };
    },
  );

  server.tool(
    "find_windows",
    "Find windows whose title, process name or window class contains a case-insensitive substring.",
    { query: z.string() },
    async ({ query }) => {
      const windows = await findWindows(query);
      return { content: [{ type: "text", text: JSON.stringify(windows, null, 2) }] };
    },
  );

  server.tool(
    "list_monitors",
    "List monitors with virtual-screen bounds (negative x/y for monitors left of/above primary), work area, DPI and scale factor. Rectangles are physical pixels.",
    async () => {
      const monitors = await listMonitors();
      return { content: [{ type: "text", text: JSON.stringify(monitors, null, 2) }] };
    },
  );

  server.tool(
    "focus_window",
    "Focus a window by handle. Restores it if minimized and works around the foreground lock (AttachThreadInput + SwitchToThisWindow fallback).",
    { handle: z.number() },
    async ({ handle }) => {
      const res = await focusWindow(handle);
      return { content: [{ type: "text", text: `winwm: focused ${handle} ${JSON.stringify(res)}` }] };
    },
  );

  server.tool(
    "move_window",
    "Move/resize a window by handle using physical pixels in virtual-screen coordinates (negative x/y allowed for secondary monitors). Returns the resulting rect and monitor.",
    { handle: z.number(), x: z.number(), y: z.number(), width: z.number(), height: z.number() },
    async ({ handle, x, y, width, height }) => {
      const res = await moveWindow(handle, x, y, width, height);
      return { content: [{ type: "text", text: `winwm: moved ${handle} -> ${JSON.stringify(res)}` }] };
    },
  );

  server.tool(
    "close_window",
    "Close one window by handle. Default sends WM_CLOSE (graceful); force: true terminates the owning process instead of killing by pid blindly.",
    { handle: z.number(), force: z.boolean().optional() },
    async ({ handle, force }) => {
      const res = await closeWindow(handle, { force });
      return { content: [{ type: "text", text: `winwm: closed ${handle} via ${res.method}` }] };
    },
  );
}
