import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

export interface AuditEvent {
  ts: string;
  edition: string;
  tool: string;
  method: string;
  path: string;
  company_id: number | null;
  status: number | string;
  duration_ms: number;
  outcome: "ok" | "error" | "blocked" | "dry_run";
  attempt?: number;
  error_code?: string;
}

export interface AuditLogger {
  log(event: Omit<AuditEvent, "ts" | "edition">): Promise<void>;
  readonly destination: string;
}

const SECRET_KEY = /(authorization|token|secret|api[-_]?key|password|bearer)/i;

/** Deep-redact any secret-looking keys and any literal occurrence of known secret values. */
export function redact<T>(value: T, secrets: string[] = []): T {
  const scrub = (s: string) => {
    let out = s.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]");
    for (const sec of secrets) if (sec && sec.length >= 4) out = out.split(sec).join("[REDACTED]");
    return out;
  };
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return scrub(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const o: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) o[k] = SECRET_KEY.test(k) ? "[REDACTED]" : walk(val);
      return o;
    }
    return v;
  };
  return walk(value) as T;
}

export function createAuditLogger(opts: { file: string | null; edition: string; secrets?: string[] }): AuditLogger {
  const secrets = opts.secrets ?? [];
  let chain: Promise<void> = Promise.resolve();
  let dirReady = false;
  return {
    destination: opts.file ?? "stderr",
    log(event) {
      const line = JSON.stringify(redact({ ts: new Date().toISOString(), edition: opts.edition, ...event }, secrets)) + "\n";
      chain = chain.then(async () => {
        try {
          if (opts.file) {
            if (!dirReady) {
              await mkdir(dirname(opts.file), { recursive: true }).catch(() => undefined);
              dirReady = true;
            }
            await appendFile(opts.file, line, { encoding: "utf8", mode: 0o600 });
          } else {
            process.stderr.write(line);
          }
        } catch (e) {
          process.stderr.write("[simpro-mcp] audit log write failed: " + (e instanceof Error ? e.message : String(e)) + "\n");
        }
      });
      return chain;
    },
  };
}
