import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { MockSimpro, MOCK_TOKEN } from "./mock-simpro-server.js";

const exec = promisify(execFile);
const ROOT = resolve(__dirname, "..");
const CORE = join(ROOT, "dist/src/index.js");

let mock: MockSimpro;
let dir: string;

beforeAll(async () => {
  if (!existsSync(CORE)) throw new Error("Build output missing. Run npm run build first.");
  mock = new MockSimpro();
  await mock.start();
  dir = await mkdtemp(join(tmpdir(), "simpro-mcp-e2e-"));
});
afterAll(async () => {
  await mock.stop();
  await rm(dir, { recursive: true, force: true });
});
beforeEach(() => mock.reset());

async function connect(entry: string, extra: Record<string, string> = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: { PATH: process.env.PATH ?? "", SIMPRO_BASE_URL: mock.url, SIMPRO_ACCESS_TOKEN: MOCK_TOKEN, SIMPRO_MIN_REQUEST_INTERVAL_MS: "0", SIMPRO_AUDIT_LOG: join(dir, "audit-" + Math.random().toString(36).slice(2) + ".jsonl"), ...extra },
    stderr: "pipe",
  });
  const client = new Client({ name: "test-client", version: "0.0.1" });
  await client.connect(transport);
  return { client, transport };
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const res: any = await client.callTool({ name, arguments: args });
  const text = res.content?.[0]?.text ?? "";
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* doctor returns text */
  }
  return { isError: !!res.isError, text, json };
}

const cleanEnv = (extra: Record<string, string> = {}) => {
  const e: Record<string, string> = { PATH: process.env.PATH ?? "", SIMPRO_BASE_URL: mock.url, SIMPRO_ACCESS_TOKEN: MOCK_TOKEN, SIMPRO_MIN_REQUEST_INTERVAL_MS: "0", ...extra };
  return e;
};

describe("Core edition over stdio", () => {
  it("exposes only the basic read-only tools", async () => {
    const { client } = await connect(CORE, { SIMPRO_READ_ONLY: "false" });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["doctor", "get_job", "get_quote", "list_companies", "list_jobs", "list_quotes"]);
    for (const t of tools) expect(t.annotations?.readOnlyHint).toBe(true);
    await client.close();
  });

  it("list_companies, list_jobs (pagination), get_job, list_quotes, get_quote, doctor", async () => {
    const audit = join(dir, "core-audit.jsonl");
    const { client } = await connect(CORE, { SIMPRO_AUDIT_LOG: audit });

    const companies = await call(client, "list_companies");
    expect(companies.isError).toBe(false);
    expect(companies.json.companies).toHaveLength(2);

    const jobs = await call(client, "list_jobs", { page_size: 4, page: 1 });
    expect(jobs.json.items).toHaveLength(4);
    expect(jobs.json.total).toBe(6);
    expect(jobs.json.pages).toBe(2);
    expect(Object.keys(jobs.json.items[0]).sort()).toEqual(["Description", "ID", "Total"]);

    const jobsCols = await call(client, "list_jobs", { columns: ["ID", "Name", "Stage"], filters: { Stage: "Progress" } });
    expect(jobsCols.json.items.every((j: any) => j.Stage === "Progress")).toBe(true);

    const job = await call(client, "get_job", { job_id: 101, include_sections: true, include_timeline: true });
    expect(job.json.job.Name).toBe("Switchboard upgrade");
    expect(job.json.job.Totals.MaterialsCost.Estimate).toBe(1000);
    expect(job.json.sections).toHaveLength(1);
    expect(job.json.timeline).toHaveLength(1);

    const missing = await call(client, "get_job", { job_id: 999 });
    expect(missing.isError).toBe(true);
    expect(missing.json.error).toMatch(/404/);

    const quotes = await call(client, "list_quotes");
    expect(quotes.json.total).toBe(6);
    const quote = await call(client, "get_quote", { quote_id: 201 });
    expect(quote.json.quote.Stage).toBe("Complete");

    const doc = await call(client, "doctor");
    expect(doc.isError).toBe(false);
    expect(doc.text).toContain("Result: ready");

    await client.close();
    expect(mock.writes()).toHaveLength(0);
    const log = await readFile(audit, "utf8");
    expect(log).not.toContain(MOCK_TOKEN);
    const lines = log.trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.length).toBeGreaterThan(5);
    expect(lines[0]).toMatchObject({ edition: "core", method: "GET", path: "/api/v1.0/companies/" });
    expect(typeof lines[0].duration_ms).toBe("number");
  });

  it("write tools do not exist in Core", async () => {
    const { client } = await connect(CORE, { SIMPRO_READ_ONLY: "false" });
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names.some((n) => /create|add|update|delete|patch|post/i.test(n))).toBe(false);
    const res: any = await client.callTool({ name: "create_record", arguments: { confirm: true } }).catch((e) => ({ isError: true, content: [{ text: String(e.message) }] }));
    expect(res.isError).toBe(true);
    await client.close();
    expect(mock.writes()).toHaveLength(0);
  });

  it("CLI: --help, --version, doctor exit codes", async () => {
    const help = await exec(process.execPath, [CORE, "--help"]);
    expect(help.stdout).toContain("simpro-mcp");
    expect(help.stdout).toContain("doctor");
    const ver = await exec(process.execPath, [CORE, "--version"]);
    expect(ver.stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
    const ok = await exec(process.execPath, [CORE, "doctor"], { env: cleanEnv() });
    expect(ok.stdout).toContain("Result: ready");
    expect(ok.stdout).toContain("Core (free, read-only)");
    expect(ok.stdout).not.toContain(MOCK_TOKEN);
    await expect(exec(process.execPath, [CORE, "doctor"], { env: cleanEnv({ SIMPRO_ACCESS_TOKEN: "bad" }) })).rejects.toMatchObject({ code: 1 });
    await expect(exec(process.execPath, [CORE, "doctor"], { env: { PATH: process.env.PATH ?? "" } })).rejects.toMatchObject({ code: 1 });
    expect(mock.writes()).toHaveLength(0);
  });
});
