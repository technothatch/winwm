import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { listWindows, focusWindow, moveWindow, closeWindow } from "./ops.js";

export function registerWindowTools(server: McpServer): void {
  server.tool(
    "list_windows",
    "List top-level windows (processes with a main window handle).",
    async () => {
      const windows = await listWindows();
      return { content: [{ type: "text", text: `winwm: ${windows.length} windows` }] };
    },
  );

  server.tool(
    "focus_window",
    "Focus a window by its handle.",
    { handle: z.number() },
    async ({ handle }) => {
      await focusWindow(handle);
      return { content: [{ type: "text", text: `winwm: focused ${handle}` }] };
    },
  );

  server.tool(
    "move_window",
    "Move/resize a window by handle.",
    { handle: z.number(), x: z.number(), y: z.number(), width: z.number(), height: z.number() },
    async ({ handle, x, y, width, height }) => {
      await moveWindow(handle, x, y, width, height);
      return { content: [{ type: "text", text: `winwm: moved ${handle} to ${x},${y} ${width}x${height}` }] };
    },
  );

  server.tool(
    "close_window",
    "Close a window by its process PID.",
    { pid: z.number() },
    async ({ pid }) => {
      await closeWindow(pid);
      return { content: [{ type: "text", text: `winwm: closed ${pid}` }] };
    },
  );
}
