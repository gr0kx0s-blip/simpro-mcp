# simpro-mcp

Read-only MCP server for the [simPRO REST API v1.0](https://developer.simprogroup.com/apidoc/). Connect Claude Desktop, Cursor or any MCP client to your simPRO build and ask about companies, jobs and quotes.

**Read-only by design.** simPRO API keys and tokens grant full access, including writes. This server only ever sends GET requests: the HTTP client itself refuses every non-GET request before it leaves the machine, and no write tools exist.

License: MIT.

## Editions

| | Free Read-Only Core | Pro / Custom Workflows (paid) |
|---|---|---|
| Tools | list_companies, list_jobs, get_job, list_quotes, get_quote, doctor | Everything in Core, plus list_customers, list_sites, list_invoices, list_schedules, list_leads, get_lead |
| Analysis | none | find_over_budget_jobs, find_stalled_quotes |
| Writes | Impossible: non-GET requests are always blocked | Off by default; optional gated writes create_lead, add_job_note (allowlist + dry-run + confirm) |
| Audit log | JSON lines to stderr or file | JSON lines to stderr or file |
| Deployment | npm / npx, Dockerfile | Private deployment bundle |
| Support | Community / best effort | Fixed-price setup, custom workflows and support, handled async by email or chat |

## Quick start

Requirements: Node.js 22+, your simPRO build URL, and a simPRO API key or OAuth2 access token.

~~~bash
git clone https://github.com/gr0kx0s-blip/simpro-mcp.git simpro-mcp
cd simpro-mcp
npm ci
npm run build

export SIMPRO_BASE_URL=https://yourcompany.simprosuite.com
export SIMPRO_ACCESS_TOKEN=your-api-key
npm run doctor
~~~

Once published to npm, the same works with npx:

~~~bash
npx simpro-mcp doctor
~~~

### Claude Desktop / Cursor

~~~json
{
  "mcpServers": {
    "simpro": {
      "command": "npx",
      "args": ["-y", "simpro-mcp"],
      "env": {
        "SIMPRO_BASE_URL": "https://yourcompany.simprosuite.com",
        "SIMPRO_ACCESS_TOKEN": "your-api-key",
        "SIMPRO_COMPANY_ID": "0"
      }
    }
  }
}
~~~

From a local build, use "command": "node" and "args": ["/absolute/path/simpro-mcp/dist/src/index.js"].

### Docker

~~~bash
docker build -t simpro-mcp .
docker run -i --rm -e SIMPRO_BASE_URL -e SIMPRO_ACCESS_TOKEN simpro-mcp
docker run --rm -e SIMPRO_BASE_URL -e SIMPRO_ACCESS_TOKEN simpro-mcp doctor
~~~

## doctor

simpro-mcp doctor (or npm run doctor) prints a short diagnostic: Node version, edition, configuration, read-only guard status, connectivity and authentication against GET /api/v1.0/companies/, the company list, and a guard self-test that attempts a POST and confirms it is refused locally. The token is never printed. Exit code is 0 when ready, 1 when something failed. The same check is available as the doctor MCP tool.

## Security and read-only guard

- This server never sends anything except GET. SIMPRO_READ_ONLY=false is ignored, and no write tools exist.
- **Audit log**: every request and every blocked write attempt is recorded as one JSON line with timestamp, edition, tool, method, path, company_id, status, duration_ms and outcome. Set SIMPRO_AUDIT_LOG=./audit.jsonl, or leave it empty for stderr. Tokens and Authorization headers are never logged; secret-looking values are redacted.
- **Rate limits and errors**: simPRO allows about 10 requests per second per build. Requests are spaced out, 429 responses are retried with Retry-After or exponential backoff, GET requests are retried on 5xx and network errors, and every request has a timeout. 401, 403, 404, 422 and 429 return short messages that say what to check.
- Keep the token in environment variables or a secrets manager, never in source control.

## Tool reference

Common arguments: company_id (default SIMPRO_COMPANY_ID or 0), page, page_size (max 250), columns, orderby, filters (simPRO field filters such as {"Stage": "Progress"} or {"DateIssued": "ge(2026-01-01)"}).

### Core

| Tool | simPRO endpoint | Notes |
|---|---|---|
| list_companies | GET /api/v1.0/companies/ | |
| list_jobs | GET /api/v1.0/companies/{companyID}/jobs/ | Pagination via Result-Total / Result-Pages headers |
| get_job | GET /api/v1.0/companies/{companyID}/jobs/{jobID} | include_sections, include_timeline fetch .../sections/ and .../timelines/ |
| list_quotes | GET /api/v1.0/companies/{companyID}/quotes/ | |
| get_quote | GET /api/v1.0/companies/{companyID}/quotes/{quoteID} | |
| doctor | GET /api/v1.0/companies/ | Diagnostics |

## Configuration

See .env.example. Main variables: SIMPRO_BASE_URL, SIMPRO_ACCESS_TOKEN (SIMPRO_API_KEY also accepted), SIMPRO_COMPANY_ID. Optional: SIMPRO_AUDIT_LOG, SIMPRO_TIMEOUT_MS, SIMPRO_MAX_RETRIES, SIMPRO_MIN_REQUEST_INTERVAL_MS.

## Development

~~~bash
npm ci
npm run build
npm test
~~~

Tests run the server as a real MCP server over stdio (Client + StdioClientTransport) against a local mock of simPRO v1.0 built from the official Swagger spec, including Bearer auth, default columns, pagination headers and 401/403/404/429, and verify that write attempts are blocked.

## Need custom workflows or private deployment?

The paid Pro / custom package adds analysis tools, extra read tools, gated writes with an audit log and a private deployment bundle. We also build custom simPRO workflows, such as daily over-budget job reports, stalled quote follow-ups, or syncing enquiries from email into simPRO leads, and private deployments inside your own infrastructure.

Everything is handled async: send your requirements by email or chat, receive a fixed-price quote, and get setup done through written instructions and a short screen recording. No calls needed.

Contact: gr0kx0s@gmail.com
