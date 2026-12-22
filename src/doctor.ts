import type { SimproConfig } from "./config.js";
import { missingSettings } from "./config.js";
import { SimproClient } from "./client.js";
import { createAuditLogger } from "./audit.js";
import { SimproError, toErrorMessage } from "./errors.js";

export interface DoctorCheck {
  name: string;
  status: "ok" | "warn" | "fail";
  detail: string;
}

export interface DoctorReport {
  ok: boolean;
  checks: DoctorCheck[];
  text: string;
}

export async function runDoctor(cfg: SimproConfig, client?: SimproClient): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];
  const c = client ?? new SimproClient(cfg, createAuditLogger({ file: cfg.auditLog, edition: cfg.edition, secrets: [cfg.accessToken] }), { readOnlyGuard: true });

  const major = Number(process.versions.node.split(".")[0]);
  checks.push({ name: "Node.js", status: major >= 22 ? "ok" : "fail", detail: "v" + process.versions.node + (major >= 22 ? "" : " (Node 22+ required)") });

  checks.push({ name: "Edition", status: "ok", detail: "Core (free, read-only)" });

  const missing = missingSettings(cfg);
  checks.push({
    name: "Configuration",
    status: missing.length ? "fail" : "ok",
    detail: missing.length ? "missing " + missing.join(", ") : "SIMPRO_BASE_URL=" + cfg.baseUrl + ", SIMPRO_ACCESS_TOKEN set (hidden), default company " + cfg.defaultCompanyId,
  });

  checks.push({ name: "Read-only guard", status: "ok", detail: "ON: every non-GET request is blocked before it is sent (always read-only)" });
  for (const w of cfg.warnings) checks.push({ name: "Config note", status: "warn", detail: w });

  if (!missing.length) {
    const t0 = Date.now();
    try {
      const res = await c.request<Array<{ ID: number; Name: string }>>("GET", "/api/v1.0/companies/", { ctx: { tool: "doctor" } });
      const list = Array.isArray(res.data) ? res.data : [];
      checks.push({ name: "Connectivity", status: "ok", detail: "GET /api/v1.0/companies/ -> " + res.status + " in " + (Date.now() - t0) + " ms" });
      checks.push({ name: "Authentication", status: "ok", detail: "Bearer token accepted" });
      checks.push({
        name: "Companies",
        status: list.length ? "ok" : "warn",
        detail: list.length ? list.map((x) => x.ID + ": " + x.Name).join("; ") : "no companies returned",
      });
      if (list.length && !list.some((x) => x.ID === cfg.defaultCompanyId)) {
        checks.push({ name: "Default company", status: "warn", detail: "SIMPRO_COMPANY_ID=" + cfg.defaultCompanyId + " is not in the company list" });
      }
    } catch (e) {
      const code = e instanceof SimproError ? e.code : "ERROR";
      checks.push({ name: "Connectivity", status: code === "UNAUTHORIZED" ? "ok" : "fail", detail: "GET /api/v1.0/companies/ failed after " + (Date.now() - t0) + " ms" });
      checks.push({ name: code === "UNAUTHORIZED" ? "Authentication" : "API check", status: "fail", detail: toErrorMessage(e) });
    }

    // Prove the guard: a POST is attempted through the client and must be refused locally, never sent.
    try {
      await c.request("POST", "/api/v1.0/companies/" + cfg.defaultCompanyId + "/leads/", { body: {}, ctx: { tool: "doctor" } });
      checks.push({ name: "Guard self-test", status: "fail", detail: "a POST was not blocked" });
    } catch (e) {
      const blocked = e instanceof SimproError && e.code === "READ_ONLY";
      checks.push({ name: "Guard self-test", status: blocked ? "ok" : "warn", detail: blocked ? "test POST refused locally, nothing sent to simPRO" : toErrorMessage(e) });
    }
  }

  const okAll = !checks.some((x) => x.status === "fail");
  const icon = { ok: "[OK]  ", warn: "[WARN]", fail: "[FAIL]" } as const;
  const lines = ["simpro-mcp doctor", "-----------------", ...checks.map((x) => icon[x.status] + " " + x.name + ": " + x.detail), "-----------------", okAll ? "Result: ready" : "Result: problems found (see [FAIL] lines)"];
  return { ok: okAll, checks, text: lines.join("\n") };
}
