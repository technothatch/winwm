import { listWindows, focusWindow, moveWindow, closeWindow } from "./ops.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (cmd === "list") {
    const windows = await listWindows();
    process.stdout.write(`winwm: ${windows.length} windows\n`);
  } else if (cmd === "focus") {
    await focusWindow(Number(args[1]));
    process.stdout.write(`winwm: focused ${args[1]}\n`);
  } else if (cmd === "move") {
    await moveWindow(Number(args[1]), Number(args[2]), Number(args[3]), Number(args[4]), Number(args[5]));
    process.stdout.write(`winwm: moved ${args[1]}\n`);
  } else if (cmd === "close") {
    await closeWindow(Number(args[1]));
    process.stdout.write(`winwm: closed ${args[1]}\n`);
  } else {
    console.error("usage: winwm <list|focus|move|close> ...");
    process.exit(2);
  }
}

main().catch((err) => {
  console.error("winwm:", err);
  process.exit(1);
});
