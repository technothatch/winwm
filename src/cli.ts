import { closeWindow, findWindows, focusWindow, listMonitors, listWindows, moveWindow } from "./ops.js";

function usage(): never {
  console.error(
    [
      "usage: winwm <command> [args]",
      "",
      "  list [--all]                 list windows (JSON)",
      "  find <substring>             find windows by title/process/class",
      "  monitors                     list monitors with bounds + scale (JSON)",
      "  focus <handle>               focus a window",
      "  move <handle> <x> <y> <w> <h> move/resize (physical px, negative x/y allowed)",
      "  close <handle> [--force]     WM_CLOSE the window (or kill the process)",
    ].join("\n"),
  );
  process.exit(2);
}

function requireNumber(value: string | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    console.error(`winwm: expected a number (got ${value ?? "nothing"})`);
    process.exit(2);
  }
  return n;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const rest = args.slice(1);
  if (!cmd) usage();

  if (cmd === "list") {
    const windows = await listWindows({ includeAll: rest.includes("--all") });
    process.stdout.write(JSON.stringify(windows, null, 2) + "\n");
  } else if (cmd === "find") {
    if (!rest[0]) usage();
    const windows = await findWindows(rest[0]);
    process.stdout.write(JSON.stringify(windows, null, 2) + "\n");
  } else if (cmd === "monitors") {
    const monitors = await listMonitors();
    process.stdout.write(JSON.stringify(monitors, null, 2) + "\n");
  } else if (cmd === "focus") {
    const res = await focusWindow(requireNumber(rest[0]));
    process.stdout.write(`winwm: focused ${rest[0]} ${JSON.stringify(res)}\n`);
  } else if (cmd === "move") {
    const res = await moveWindow(
      requireNumber(rest[0]),
      requireNumber(rest[1]),
      requireNumber(rest[2]),
      requireNumber(rest[3]),
      requireNumber(rest[4]),
    );
    process.stdout.write(`winwm: moved ${rest[0]} -> ${JSON.stringify(res)}\n`);
  } else if (cmd === "close") {
    const res = await closeWindow(requireNumber(rest[0]), { force: rest.includes("--force") });
    process.stdout.write(`winwm: closed ${rest[0]} via ${res.method}\n`);
  } else {
    usage();
  }
}

main().catch((err) => {
  console.error("winwm:", err instanceof Error ? err.message : err);
  process.exit(1);
});
