import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { SimproClient } from "./client.js";
import { createAuditLogger } from "./audit.js";
import { registerCoreTools } from "./tools.js";

export const VERSION = "0.1.0";

export function createCoreServer(env: NodeJS.ProcessEnv = process.env): { server: McpServer; client: SimproClient } {
  const cfg = loadConfig(env);
  const audit = createAuditLogger({ file: cfg.auditLog, edition: "core", secrets: [cfg.accessToken] });
  // Core: the HTTP client refuses every non-GET request, unconditionally.
  const client = new SimproClient(cfg, audit, { readOnlyGuard: true });
  const server = new McpServer({ name: "simpro-mcp", version: VERSION });
  registerCoreTools(server, client, cfg);
  return { server, client };
}

export async function startCoreStdio(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const { server } = createCoreServer(env);
  await server.connect(new StdioServerTransport());
}
