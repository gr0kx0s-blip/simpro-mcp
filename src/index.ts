#!/usr/bin/env node
import { loadConfig } from "./config.js";
import { runDoctor } from "./doctor.js";
import { startCoreStdio, VERSION } from "./server.js";

const HELP = `simpro-mcp ${VERSION} (Core, read-only) - MCP server for the simPRO REST API v1.0

Usage:
  simpro-mcp              Start the MCP server on stdio (for Claude Desktop, Cursor, etc.)
  simpro-mcp doctor       Check configuration, auth, connectivity and the read-only guard
  simpro-mcp --version    Print version
  simpro-mcp --help       Show this help

Environment:
  SIMPRO_BASE_URL         Your simPRO build URL, e.g. https://yourcompany.simprosuite.com
  SIMPRO_ACCESS_TOKEN     simPRO API key or OAuth2 access token (sent as Authorization: Bearer <token>)
  SIMPRO_COMPANY_ID       Default company ID (default 0)
  SIMPRO_AUDIT_LOG        Audit log file (JSON lines); default stderr
  SIMPRO_TIMEOUT_MS       Request timeout (default 30000)
  SIMPRO_MAX_RETRIES      Retries on 429/5xx/network errors (default 3)
`;

export async function main(argv = process.argv.slice(2), env = process.env): Promise<number> {
  const cmd = argv[0];
  if (cmd === "--help" || cmd === "-h" || cmd === "help") {
    process.stdout.write(HELP);
    return 0;
  }
  if (cmd === "--version" || cmd === "-v") {
    process.stdout.write(VERSION + "\n");
    return 0;
  }
  if (cmd === "doctor") {
    const cfg = loadConfig(env);
    const report = await runDoctor(cfg);
    process.stdout.write(report.text + "\n");
    return report.ok ? 0 : 1;
  }
  if (cmd && cmd !== "serve") {
    process.stderr.write("Unknown command: " + cmd + "\n\n" + HELP);
    return 2;
  }
  await startCoreStdio(env);
  return -1; // keep running
}

const isEntry = !!process.argv[1] && /[\\/]index\.(js|ts)$/.test(process.argv[1]);
if (isEntry) {
  main().then(
    (code) => {
      if (code >= 0) process.exit(code);
    },
    (e) => {
      process.stderr.write("[simpro-mcp] fatal: " + (e instanceof Error ? e.message : String(e)) + "\n");
      process.exit(1);
    },
  );
}
