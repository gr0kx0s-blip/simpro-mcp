export class SimproError extends Error {
  readonly status?: number;
  readonly code: string;
  constructor(message: string, code: string, status?: number) {
    super(message);
    this.name = "SimproError";
    this.code = code;
    this.status = status;
  }
}

export class ReadOnlyViolationError extends SimproError {
  constructor(message: string) {
    super(message, "READ_ONLY");
    this.name = "ReadOnlyViolationError";
  }
}

export interface SimproApiErrorItem {
  path?: string | null;
  message?: string;
  value?: unknown;
}

function apiMessages(body: unknown): string {
  if (body && typeof body === "object" && Array.isArray((body as { errors?: unknown }).errors)) {
    const items = (body as { errors: SimproApiErrorItem[] }).errors;
    return items
      .map((e) => (e.path ? e.path + ": " : "") + (e.message ?? ""))
      .filter(Boolean)
      .join("; ");
  }
  return "";
}

/** Map an HTTP status to a clean, actionable message. Never includes the token. */
export function errorForStatus(status: number, method: string, path: string, body: unknown): SimproError {
  const detail = apiMessages(body);
  const where = method + " " + path;
  switch (status) {
    case 400:
      return new SimproError("simPRO rejected the request (" + where + ", 400 Bad Request)" + (detail ? ": " + detail : "") + ".", "BAD_REQUEST", status);
    case 401:
      return new SimproError(
        "simPRO authentication failed (401) on " + where + ". Check SIMPRO_ACCESS_TOKEN: the API key or OAuth2 access token may be wrong, revoked or expired. Run: simpro-mcp doctor",
        "UNAUTHORIZED",
        status,
      );
    case 403:
      return new SimproError(
        "simPRO refused access (403) on " + where + ". The token is valid but lacks permission for this resource or company" + (detail ? ": " + detail : "") + ".",
        "FORBIDDEN",
        status,
      );
    case 404:
      return new SimproError("Not found (404) on " + where + (detail ? ": " + detail : "") + ". Check the ID and company_id (single-company builds use 0).", "NOT_FOUND", status);
    case 422:
      return new SimproError("simPRO validation failed (422) on " + where + (detail ? ": " + detail : "") + ".", "VALIDATION", status);
    case 429:
      return new SimproError(
        "simPRO rate limit hit (429) on " + where + " after retries. simPRO allows about 10 requests per second per build; wait a moment and retry.",
        "RATE_LIMITED",
        status,
      );
    default:
      if (status >= 500) return new SimproError("simPRO server error (" + status + ") on " + where + ". Try again later.", "SERVER_ERROR", status);
      return new SimproError("Unexpected simPRO response (" + status + ") on " + where + (detail ? ": " + detail : "") + ".", "HTTP_ERROR", status);
  }
}

export function toErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
