import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MockSimpro, MOCK_TOKEN } from "./mock-simpro-server.js";
import { loadConfig } from "../src/config.js";
import { SimproClient } from "../src/client.js";
import { createAuditLogger, redact } from "../src/audit.js";
import { runDoctor } from "../src/doctor.js";

let mock: MockSimpro;
let dir: string;

beforeAll(async () => {
  mock = new MockSimpro();
  await mock.start();
  dir = await mkdtemp(join(tmpdir(), "simpro-mcp-test-"));
});
afterAll(async () => {
  await mock.stop();
  await rm(dir, { recursive: true, force: true });
});
beforeEach(() => mock.reset());

const env = (extra: Record<string, string> = {}) => ({ SIMPRO_BASE_URL: mock.url, SIMPRO_ACCESS_TOKEN: MOCK_TOKEN, SIMPRO_MIN_REQUEST_INTERVAL_MS: "0", ...extra });

describe("configuration defaults", () => {
  it("read-only is always on", () => {
    expect(loadConfig(env()).readOnly).toBe(true);
  });
  it("ignores SIMPRO_READ_ONLY=false", () => {
    const c = loadConfig(env({ SIMPRO_READ_ONLY: "false" }));
    expect(c.readOnly).toBe(true);
    expect(c.warnings.length).toBe(1);
  });
  it("normalizes base URL", () => {
    expect(loadConfig({ SIMPRO_BASE_URL: "acme.simprosuite.com/" }).baseUrl).toBe("https://acme.simprosuite.com");
    expect(loadConfig({ SIMPRO_BASE_URL: "https://acme.simprosuite.com/api/v1.0/" }).baseUrl).toBe("https://acme.simprosuite.com");
  });
});

describe("HTTP read-only guard", () => {
  it("blocks POST/PATCH/PUT/DELETE before any HTTP call, even with SIMPRO_READ_ONLY=false", async () => {
    const cfg = loadConfig(env({ SIMPRO_READ_ONLY: "false" }));
    const client = new SimproClient(cfg, createAuditLogger({ file: null, edition: "core" }), { readOnlyGuard: true });
    for (const m of ["POST", "PATCH", "PUT", "DELETE"] as const) {
      await expect(client.request(m, "/api/v1.0/companies/0/leads/", { body: { Customer: 1, Site: 1 }, ctx: { tool: "t" } })).rejects.toMatchObject({ code: "READ_ONLY" });
    }
    expect(mock.requests.length).toBe(0);
  });
});

describe("errors and retries", () => {
  it("401 gives an actionable message without the token", async () => {
    const cfg = loadConfig(env({ SIMPRO_ACCESS_TOKEN: "wrong-secret-token" }));
    const client = new SimproClient(cfg, createAuditLogger({ file: null, edition: "core" }), { readOnlyGuard: true });
    await expect(client.request("GET", "/api/v1.0/companies/", { ctx: { tool: "t" } })).rejects.toThrow(/401.*SIMPRO_ACCESS_TOKEN/);
    await client.request("GET", "/api/v1.0/companies/", { ctx: { tool: "t" } }).catch((e) => expect(String(e.message)).not.toContain("wrong-secret-token"));
  });
  it("404 maps cleanly", async () => {
    const client = new SimproClient(loadConfig(env()), createAuditLogger({ file: null, edition: "core" }), { readOnlyGuard: true });
    await expect(client.get("/api/v1.0/companies/0/jobs/999", { tool: "get_job" }, 0)).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
  it("retries 429 honouring Retry-After and then succeeds", async () => {
    const client = new SimproClient(loadConfig(env({ SIMPRO_ACCESS_TOKEN: "rate-limited" })), createAuditLogger({ file: null, edition: "core" }), { readOnlyGuard: true });
    const res = await client.request<unknown[]>("GET", "/api/v1.0/companies/", { ctx: { tool: "t" } });
    expect(res.status).toBe(200);
    expect(mock.requests.length).toBe(3);
  });
  it("gives up after max retries on persistent 429", async () => {
    const client = new SimproClient(loadConfig(env({ SIMPRO_ACCESS_TOKEN: "always-429", SIMPRO_MAX_RETRIES: "1" })), createAuditLogger({ file: null, edition: "core" }), { readOnlyGuard: true });
    await expect(client.request("GET", "/api/v1.0/companies/", { ctx: { tool: "t" } })).rejects.toMatchObject({ status: 429 });
    expect(mock.requests.length).toBe(2);
  });
  it("sends Bearer auth header", async () => {
    const client = new SimproClient(loadConfig(env()), createAuditLogger({ file: null, edition: "core" }), { readOnlyGuard: true });
    await client.request("GET", "/api/v1.0/companies/", { ctx: { tool: "t" } });
    expect(mock.requests[0].auth).toBe("Bearer " + MOCK_TOKEN);
  });
  it("reads pagination headers", async () => {
    const client = new SimproClient(loadConfig(env()), createAuditLogger({ file: null, edition: "core" }), { readOnlyGuard: true });
    const p = await client.list("/api/v1.0/companies/0/jobs/", { pageSize: 2, page: 2 }, { tool: "list_jobs" }, 0);
    expect(p.items.length).toBe(2);
    expect(p.total).toBe(6);
    expect(p.pages).toBe(3);
    expect(p.count).toBe(2);
  });
});

describe("audit log redaction", () => {
  it("never writes the token, redacts secret-looking keys and Bearer strings", async () => {
    const file = join(dir, "audit.jsonl");
    const logger = createAuditLogger({ file, edition: "core", secrets: [MOCK_TOKEN] });
    await logger.log({ tool: "x", method: "GET", path: "/p?t=" + MOCK_TOKEN, company_id: 0, status: 200, duration_ms: 1, outcome: "ok" });
    await logger.log({ tool: "Authorization: Bearer abc.def", method: "GET", path: "/", company_id: null, status: 200, duration_ms: 1, outcome: "ok", ...({ access_token: "zzz", nested: { api_key: "kkk" } } as object) });
    const text = await readFile(file, "utf8");
    expect(text).not.toContain(MOCK_TOKEN);
    expect(text).not.toContain("abc.def");
    expect(text).not.toContain("zzz");
    expect(text).not.toContain("kkk");
    for (const line of text.trim().split("\n")) expect(() => JSON.parse(line)).not.toThrow();
    expect(redact({ Authorization: "Bearer x" })).toEqual({ Authorization: "[REDACTED]" });
  });
});

describe("doctor", () => {
  it("reports ready and proves the guard without sending writes", async () => {
    const r = await runDoctor(loadConfig(env()));
    expect(r.ok).toBe(true);
    expect(r.text).toContain("Result: ready");
    expect(r.text).toContain("Read-only guard");
    expect(r.text).not.toContain(MOCK_TOKEN);
    expect(mock.writes().length).toBe(0);
  });
  it("reports failure on bad token", async () => {
    const r = await runDoctor(loadConfig(env({ SIMPRO_ACCESS_TOKEN: "nope" })));
    expect(r.ok).toBe(false);
    expect(r.text).toContain("Authentication");
  });
  it("reports missing settings", async () => {
    const r = await runDoctor(loadConfig({}));
    expect(r.ok).toBe(false);
    expect(r.text).toContain("SIMPRO_BASE_URL");
  });
});
