/**
 * Configuration loaded from environment variables.
 * Tokens are kept in memory only and are never printed or logged.
 */

export interface SimproConfig {
  edition: "core";
  baseUrl: string;
  accessToken: string;
  defaultCompanyId: number;
  /** Always true: this server is read-only and never sends non-GET requests. */
  readOnly: true;
  /** null => stderr */
  auditLog: string | null;
  timeoutMs: number;
  maxRetries: number;
  /** Minimum spacing between requests (simPRO limit: 10 requests/second per build). */
  minRequestIntervalMs: number;
  warnings: string[];
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === "") return fallback;
  const v = value.trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(v)) return true;
  if (["false", "0", "no", "off"].includes(v)) return false;
  return fallback;
}

function parseIntEnv(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

/** Normalise the build URL: accept "acme.simprosuite.com" or full URLs, strip trailing slashes and /api/... */
export function normalizeBaseUrl(raw: string): string {
  let v = raw.trim();
  if (!/^https?:\/\//i.test(v)) v = "https://" + v;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new ConfigError("SIMPRO_BASE_URL is not a valid URL.");
  }
  if (u.username || u.password) throw new ConfigError("SIMPRO_BASE_URL must not contain credentials.");
  let path = u.pathname.replace(/\/+$/, "");
  path = path.replace(/\/api(\/v[\d.]+)?$/i, "");
  return u.origin + path;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): SimproConfig {
  const warnings: string[] = [];
  const rawBase = env.SIMPRO_BASE_URL ?? "";
  const token = (env.SIMPRO_ACCESS_TOKEN ?? env.SIMPRO_API_KEY ?? "").trim();
  const baseUrl = rawBase.trim() ? normalizeBaseUrl(rawBase) : "";

  if (!parseBool(env.SIMPRO_READ_ONLY, true)) {
    warnings.push("SIMPRO_READ_ONLY=false is ignored: this server is read-only and never sends write requests.");
  }

  const auditRaw = (env.SIMPRO_AUDIT_LOG ?? "").trim();
  const auditLog = auditRaw && auditRaw.toLowerCase() !== "stderr" ? auditRaw : null;

  return {
    edition: "core",
    baseUrl,
    accessToken: token,
    defaultCompanyId: parseIntEnv(env.SIMPRO_COMPANY_ID, 0, 0, Number.MAX_SAFE_INTEGER),
    readOnly: true,
    auditLog,
    timeoutMs: parseIntEnv(env.SIMPRO_TIMEOUT_MS, 30000, 1000, 300000),
    maxRetries: parseIntEnv(env.SIMPRO_MAX_RETRIES, 3, 0, 10),
    minRequestIntervalMs: parseIntEnv(env.SIMPRO_MIN_REQUEST_INTERVAL_MS, 110, 0, 5000),
    warnings,
  };
}

export function missingSettings(cfg: SimproConfig): string[] {
  const missing: string[] = [];
  if (!cfg.baseUrl) missing.push("SIMPRO_BASE_URL");
  if (!cfg.accessToken) missing.push("SIMPRO_ACCESS_TOKEN");
  return missing;
}
