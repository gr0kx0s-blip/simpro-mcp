import type { SimproConfig } from "./config.js";
import { missingSettings, ConfigError } from "./config.js";
import { SimproError, ReadOnlyViolationError, errorForStatus } from "./errors.js";
import type { AuditLogger } from "./audit.js";

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface RequestContext {
  tool: string;
}

export interface Page<T = Record<string, unknown>> {
  items: T[];
  page: number;
  pageSize: number;
  total: number | null;
  pages: number | null;
  count: number | null;
}

export interface ListQuery {
  page?: number;
  pageSize?: number;
  columns?: string[];
  orderby?: string;
  search?: "all" | "any";
  /** simPRO field filters, e.g. { Stage: "Progress", DateIssued: "ge(2026-01-01)" } */
  filters?: Record<string, string | number | boolean | undefined>;
}

export const USER_AGENT = "simpro-mcp/0.1.0 (+https://developer.simprogroup.com/apidoc/)";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function parseRetryAfter(h: string | null): number | null {
  if (!h) return null;
  const secs = Number(h);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const date = Date.parse(h);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return null;
}

function numHeader(h: Headers, name: string): number | null {
  const v = h.get(name);
  if (v === null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function companyPath(companyId: number, rest: string): string {
  return "/api/v1.0/companies/" + encodeURIComponent(String(companyId)) + rest;
}

/**
 * HTTP client for the simPRO REST API v1.0.
 * Auth: "Authorization: Bearer <access_token>" (official docs, API key / OAuth2 workflows).
 * Guard: when readOnlyGuard is true, any non-GET request is rejected before a socket is opened.
 */
export class SimproClient {
  readonly readOnlyGuard: boolean;
  private lastRequestAt = 0;
  private gate: Promise<void> = Promise.resolve();

  constructor(
    readonly config: SimproConfig,
    private readonly audit: AuditLogger,
    opts: { readOnlyGuard: boolean },
  ) {
    this.readOnlyGuard = opts.readOnlyGuard;
  }

  /** Always refuses: this server never sends writes. */
  protected writePermitted(_method: HttpMethod, _path: string, _ctx: RequestContext): { ok: boolean; reason: string } {
    return { ok: false, reason: "This server is read-only." };
  }

  private async throttle(): Promise<void> {
    const interval = this.config.minRequestIntervalMs;
    if (interval <= 0) return;
    const prev = this.gate;
    let release!: () => void;
    this.gate = new Promise<void>((r) => (release = r));
    await prev;
    const wait = this.lastRequestAt + interval - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastRequestAt = Date.now();
    release();
  }

  async request<T = unknown>(
    method: HttpMethod,
    path: string,
    opts: { query?: Record<string, string | number | boolean | undefined>; body?: unknown; ctx: RequestContext; companyId?: number | null },
  ): Promise<{ status: number; data: T; headers: Headers }> {
    const started = Date.now();
    const companyId = opts.companyId ?? null;
    const upper = method.toUpperCase() as HttpMethod;

    if (upper !== "GET") {
      let reason = "";
      if (this.readOnlyGuard) reason = "Blocked by the read-only guard: " + upper + " " + path + " was not sent.";
      else {
        const p = this.writePermitted(upper, path, opts.ctx);
        if (!p.ok) reason = p.reason;
      }
      if (reason) {
        await this.audit.log({ tool: opts.ctx.tool, method: upper, path, company_id: companyId, status: "blocked", duration_ms: Date.now() - started, outcome: "blocked", error_code: "READ_ONLY" });
        throw new ReadOnlyViolationError(reason);
      }
    }

    const missing = missingSettings(this.config);
    if (missing.length) throw new ConfigError("Missing configuration: " + missing.join(", ") + ". See .env.example.");

    const url = new URL(this.config.baseUrl + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    }

    const maxAttempts = this.config.maxRetries + 1;
    let lastError: SimproError | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await this.throttle();
      const attemptStart = Date.now();
      let res: Response;
      try {
        res = await fetch(url, {
          method: upper,
          headers: {
            Authorization: "Bearer " + this.config.accessToken,
            Accept: "application/json",
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
          },
          body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
          signal: AbortSignal.timeout(this.config.timeoutMs),
          redirect: "manual",
        });
      } catch (e) {
        const isTimeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
        lastError = new SimproError(
          isTimeout
            ? "simPRO request timed out after " + this.config.timeoutMs + " ms (" + upper + " " + path + "). Increase SIMPRO_TIMEOUT_MS or retry."
            : "Could not reach simPRO at " + this.config.baseUrl + " (" + upper + " " + path + "): " + (e instanceof Error ? e.message : String(e)) + ". Check SIMPRO_BASE_URL and network access.",
          isTimeout ? "TIMEOUT" : "NETWORK",
        );
        await this.audit.log({ tool: opts.ctx.tool, method: upper, path, company_id: companyId, status: lastError.code.toLowerCase(), duration_ms: Date.now() - attemptStart, outcome: "error", attempt, error_code: lastError.code });
        // Only GET is retried on network errors; a write might have been applied.
        if (upper === "GET" && attempt < maxAttempts) {
          await sleep(Math.min(8000, 500 * 2 ** (attempt - 1)));
          continue;
        }
        throw lastError;
      }

      const text = await res.text();
      let data: unknown = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }

      if (res.ok) {
        await this.audit.log({ tool: opts.ctx.tool, method: upper, path, company_id: companyId, status: res.status, duration_ms: Date.now() - attemptStart, outcome: "ok", attempt });
        return { status: res.status, data: data as T, headers: res.headers };
      }

      const err = errorForStatus(res.status, upper, path, data);
      await this.audit.log({ tool: opts.ctx.tool, method: upper, path, company_id: companyId, status: res.status, duration_ms: Date.now() - attemptStart, outcome: "error", attempt, error_code: err.code });

      const retryable = res.status === 429 || (res.status >= 500 && upper === "GET") || (res.status >= 300 && res.status < 400);
      if (res.status >= 300 && res.status < 400) {
        throw new SimproError("simPRO redirected (" + res.status + ") on " + upper + " " + path + ". Check SIMPRO_BASE_URL (use https and your build hostname).", "REDIRECT", res.status);
      }
      if (retryable && attempt < maxAttempts) {
        const ra = parseRetryAfter(res.headers.get("retry-after"));
        const backoff = res.status === 429 ? 1000 * 2 ** (attempt - 1) : 500 * 2 ** (attempt - 1);
        await sleep(Math.min(15000, ra ?? backoff));
        lastError = err;
        continue;
      }
      throw err;
    }
    throw lastError ?? new SimproError("Request failed.", "HTTP_ERROR");
  }

  async list<T = Record<string, unknown>>(path: string, q: ListQuery, ctx: RequestContext, companyId: number | null): Promise<Page<T>> {
    const page = q.page ?? 1;
    const pageSize = Math.min(250, Math.max(1, q.pageSize ?? 30));
    const query: Record<string, string | number | boolean | undefined> = {
      page,
      pageSize,
      columns: q.columns?.length ? q.columns.join(",") : undefined,
      orderby: q.orderby,
      search: q.search,
      ...(q.filters ?? {}),
    };
    const res = await this.request<T[]>("GET", path, { query, ctx, companyId });
    const items = Array.isArray(res.data) ? res.data : [];
    return {
      items,
      page,
      pageSize,
      total: numHeader(res.headers, "result-total"),
      pages: numHeader(res.headers, "result-pages"),
      count: numHeader(res.headers, "result-count"),
    };
  }

  async get<T = Record<string, unknown>>(path: string, ctx: RequestContext, companyId: number | null, columns?: string[]): Promise<T> {
    const res = await this.request<T>("GET", path, { query: { columns: columns?.length ? columns.join(",") : undefined }, ctx, companyId });
    return res.data;
  }

  /** Fetch multiple pages until maxItems is reached or the last page is read. */
  async scan<T = Record<string, unknown>>(path: string, q: ListQuery, ctx: RequestContext, companyId: number | null, maxItems: number): Promise<{ items: T[]; total: number | null; truncated: boolean }> {
    const items: T[] = [];
    let page = 1;
    let total: number | null = null;
    let pages: number | null = null;
    const pageSize = 250;
    for (;;) {
      const p = await this.list<T>(path, { ...q, page, pageSize }, ctx, companyId);
      items.push(...p.items);
      total = p.total ?? total;
      pages = p.pages ?? pages;
      if (items.length >= maxItems) break;
      if (p.items.length === 0) break;
      if (pages !== null ? page >= pages : p.items.length < pageSize) break;
      page++;
    }
    const truncated = items.length > maxItems || (total !== null && items.length < total && items.length >= maxItems);
    return { items: items.slice(0, maxItems), total, truncated };
  }
}
