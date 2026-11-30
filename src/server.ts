import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerWindowTools } from "./tools.js";

const server = new McpServer({ name: "winwm", version: "0.1.0" });

registerWindowTools(server);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("winwm: failed to start MCP server:", err);
  process.exit(1);
});
