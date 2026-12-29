<p align="center">
  <img src="assets/banner.png" alt="simpro-mcp: Read-Only MCP Server for the simPRO API" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square"></a>
  <img alt="Node.js 22+" src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="MCP Compatible" src="https://img.shields.io/badge/MCP-Compatible-06B6D4?style=flat-square">
  <img alt="Read-Only Safe" src="https://img.shields.io/badge/Read--Only-Safe-10B981?style=flat-square&logo=shieldsdotio&logoColor=white">
  <a href="https://glama.ai/mcp/servers/gr0kx0s-blip/simpro-mcp"><img alt="simpro-mcp on Glama" src="https://glama.ai/mcp/servers/gr0kx0s-blip/simpro-mcp/badges/score.svg"></a>
</p>

<div align="center">

[![M8ven Score](https://m8ven.ai/badge/mcp/gr0kx0s-blip-simpro-mcp-hpsaae?v=680de5d57f3afad5f043c1c1e6b37034)](https://m8ven.ai/mcp/gr0kx0s-blip-simpro-mcp-hpsaae?s=readme)

</div>

# simpro-mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-gr0kx0s-blip-simpro-mcp-58d7a261/badge.svg)](https://www.tensorblock.co/mcp/servers/github-gr0kx0s-blip-simpro-mcp-58d7a261)

**Read-only MCP server for the [simPRO REST API v1.0](https://developer.simprogroup.com/apidoc/).** Connect Claude Desktop, Cursor or any MCP client to your simPRO build and ask about companies, jobs and quotes in plain English.

## Why this exists

simPRO API keys and OAuth tokens grant **full access to your build, including writes**. simPRO has no official MCP server, so most teams that want to point an AI assistant at simPRO would have to hand that full-access token to a general-purpose tool.

Official simPRO API team posts:

- **2026-09-22**, [topic 3850](https://apiforum.simprogroup.com/viewtopic.php?f=4&t=3850&view=print): OAuth scopes are unused (`scope: null`). The team suggested a lightweight GET-only proxy.
- **2026-12-23**, [topic 3978](https://apiforum.simprogroup.com/viewtopic.php?f=2&t=3978): the REST API does not apply Security Group permissions to each resource and action.

`simpro-mcp` removes that risk. It enforces a **hard read-only gate at the HTTP client layer**: every non-GET request is refused before it leaves the machine, `SIMPRO_READ_ONLY=false` is ignored, and no write tools exist in this edition. Your assistant can read live jobs, quotes and companies, and physically cannot change anything.

<p align="center">
  <img src="assets/demo-preview.png" alt="Left: an AI chat listing open jobs and pending quotes from simPRO using list_jobs and list_quotes. Right: simpro-mcp doctor output with all checks OK and Result: ready." width="100%">
</p>

<p align="center">
  <img src="assets/architecture.png" alt="Architecture: AI clients talk to simpro-mcp over stdio JSON-RPC; simpro-mcp sends only HTTPS GET requests to the simPRO API v1.0." width="100%">
</p>

## Features

- **Hard GET-only gate** in the HTTP client: POST, PUT, PATCH and DELETE are blocked locally and never sent.
- **6 read-only tools**: list_companies, list_jobs, get_job, list_quotes, get_quote, doctor.
- **`doctor` diagnostics**: checks Node version, configuration, the read-only guard, connectivity, authentication and company discovery, and runs a guard self-test.
- **Audit log**: one JSON line per request and per blocked write attempt. Tokens and Authorization headers are never logged; secret-looking values are redacted.
- **Rate-limit friendly**: requests are spaced out, 429 responses are retried with Retry-After or exponential backoff, and every request has a timeout.
- **Verified against the official simPRO Swagger v1.0 spec** through an end-to-end test suite over real MCP stdio transport.
- **Docker image** included.

## Core (Free, MIT) vs Pro (Commercial)

| | Core (Free, MIT) | Pro (Commercial) |
|---|---|---|
| Price | Free | Paid, fixed-price quote |
| Read-only tools | list_companies, list_jobs, get_job, list_quotes, get_quote, doctor | Everything in Core, plus customers, sites, invoices, schedules and leads |
| Analysis | none | Over-budget job scanner, stalled-quote scanner |
| Writes | Impossible: non-GET requests are always blocked | Off by default; optional gated writes with allowlist, dry-run and audit log |
| Audit log | JSON lines to stderr or file, token redaction | JSON lines to stderr or file, token redaction |
| Deployment | npm / npx, Dockerfile | Docker production bundle, private deployment in your infrastructure |
| Setup and support | Community / best effort | Async self-serve setup with written instructions and a short screen recording |

Pro setup is fully async: send your requirements by email, receive a fixed-price quote, and get set up through written instructions. No calls needed.

**Get Pro:** [gr0kx0s@gmail.com](mailto:gr0kx0s@gmail.com)

## Comparison with other simPRO MCP options

Checked 2026-12-24.

| Option | How it runs | Access | Price | Notes |
|---|---|---|---|---|
| simpro-mcp (this repo) | Local stdio (Node 22+ / Docker) | Hard GET-only gate, zero write tools | Free, MIT (optional Pro fixed-price) | 6 Core tools (companies, jobs, quotes, doctor), audit log, 429 retry, Glama quality rating A. Customers/sites/invoices are Pro only. |
| [atmask/simpro-mcp](https://github.com/atmask/simpro-mcp) | Local stdio (Rust, .mcpb) | GET-only | No license file listed | 20 read-only tools including customers, sites, invoices, schedules. Listed on LobeHub as unvalidated. |
| [ozmarks/simpro-mcp](https://github.com/ozmarks/simpro-mcp) | Local stdio / OAuth broker / Docker | Read + write (generic POST/PUT/DELETE) | FSL-1.1-ALv2 (source-available) | Explicit warning that agents can alter or delete live data. |
| [Cotlet](https://cotlet.dev/integrations/simpro-api-mcp-server) | Hosted cloud browser | Read + write, optional read-only key | 7-day trial, credits from $29 (5k) to $249 (60k) | No simPRO API key required, stores session in cloud browser, listed in Official MCP Registry. |
| [AI Pathway](https://aipathway.com.au/explore-ai/claude-and-simpro) | Hosted MCP (OAuth) | Read-only free tier, drafts with approval | Free (10 read req/day), from A$19/mo | Listed on Glama and as a Cursor plugin. |
| [Doovalacky](https://doovalacky.ai/connect-simpro-to-claude) | Hosted backup + MCP | Read by default, writes opt-in | A$49 + GST/mo | AI reads synced backup rather than live API writes. |
| [SyncHub](https://www.synchub.io/connectors/simpro/mcp) / [Tugger](https://tuggerapp.com/SimproIntegration) | Hosted data sync + MCP | Read-only | SyncHub $10 + from $49/mo, Tugger from £300/mo | Reporting over synced warehouse copies. |

FAQ and comparison guide: [https://gr0kx0s-blip.github.io/simpro-mcp/](https://gr0kx0s-blip.github.io/simpro-mcp/) (active once GitHub Pages is enabled from `main /docs`). Also listed on [Glama](https://glama.ai/mcp/servers/gr0kx0s-blip/simpro-mcp) and [awesome-mcp-servers](https://github.com/Sagargupta16/awesome-mcp-servers).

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

Add this to your MCP configuration (`claude_desktop_config.json` for Claude Desktop, `.cursor/mcp.json` for Cursor):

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

From a local build, use `"command": "node"` and `"args": ["/absolute/path/simpro-mcp/dist/src/index.js"]`.

### Docker

Build locally:

~~~bash
docker build -t simpro-mcp .
docker run -i --rm -e SIMPRO_BASE_URL -e SIMPRO_ACCESS_TOKEN simpro-mcp
docker run --rm -e SIMPRO_BASE_URL -e SIMPRO_ACCESS_TOKEN simpro-mcp doctor
~~~

Published GHCR image `ghcr.io/gr0kx0s-blip/simpro-mcp:0.1.0` becomes available after the first publish workflow run. GitHub creates a new GHCR package as private by default, so set the `simpro-mcp` package visibility to Public before pulling.

~~~bash
docker run -i --rm -e SIMPRO_BASE_URL -e SIMPRO_ACCESS_TOKEN ghcr.io/gr0kx0s-blip/simpro-mcp:0.1.0
docker run --rm -e SIMPRO_BASE_URL -e SIMPRO_ACCESS_TOKEN ghcr.io/gr0kx0s-blip/simpro-mcp:0.1.0 doctor
~~~

## doctor

`simpro-mcp doctor` (or `npm run doctor`) prints a short diagnostic: Node version, edition, configuration, read-only guard status, connectivity and authentication against `GET /api/v1.0/companies/`, the company list, and a guard self-test that attempts a POST and confirms it is refused locally. The token is never printed. Exit code is 0 when ready, 1 when something failed. The same check is available as the `doctor` MCP tool.

~~~text
simpro-mcp doctor
-----------------
[OK]   Node.js: v24.24.0
[OK]   Edition: Core (free, read-only)
[OK]   Configuration: SIMPRO_BASE_URL=https://yourcompany.simprosuite.com, SIMPRO_ACCESS_TOKEN set (hidden), default company 0
[OK]   Read-only guard: ON: every non-GET request is blocked before it is sent (always read-only)
[OK]   Connectivity: GET /api/v1.0/companies/ -> 200 in 184 ms
[OK]   Authentication: Bearer token accepted
[OK]   Companies: 0: Example Contracting
[OK]   Guard self-test: test POST refused locally, nothing sent to simPRO
-----------------
Result: ready
~~~

## Security and read-only guard

- This server never sends anything except GET. `SIMPRO_READ_ONLY=false` is ignored, and no write tools exist.
- **Audit log**: every request and every blocked write attempt is recorded as one JSON line with timestamp, edition, tool, method, path, company_id, status, duration_ms and outcome. Set `SIMPRO_AUDIT_LOG=./audit.jsonl`, or leave it empty for stderr. Tokens and Authorization headers are never logged; secret-looking values are redacted.
- **Rate limits and errors**: simPRO allows about 10 requests per second per build. Requests are spaced out, 429 responses are retried with Retry-After or exponential backoff, GET requests are retried on 5xx and network errors, and every request has a timeout. 401, 403, 404, 422 and 429 return short messages that say what to check.
- Keep the token in environment variables or a secrets manager, never in source control.

## Tool reference

Common arguments: `company_id` (default `SIMPRO_COMPANY_ID` or 0), `page`, `page_size` (max 250), `columns`, `orderby`, `filters` (simPRO field filters such as `{"Stage": "Progress"}` or `{"DateIssued": "ge(2026-01-01)"}`).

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

See [.env.example](.env.example). Main variables: `SIMPRO_BASE_URL`, `SIMPRO_ACCESS_TOKEN` (`SIMPRO_API_KEY` also accepted), `SIMPRO_COMPANY_ID`. Optional: `SIMPRO_AUDIT_LOG`, `SIMPRO_TIMEOUT_MS`, `SIMPRO_MAX_RETRIES`, `SIMPRO_MIN_REQUEST_INTERVAL_MS`.

## Development

~~~bash
npm ci
npm run build
npm test
~~~

Tests run the server as a real MCP server over stdio (Client + StdioClientTransport) against a local mock of simPRO v1.0 built from the official Swagger spec, including Bearer auth, default columns, pagination headers and 401/403/404/429, and verify that write attempts are blocked.

## Need custom workflows or private deployment?

We also build custom simPRO workflows, such as daily over-budget job reports, stalled quote follow-ups, or syncing enquiries from email into simPRO leads, and private deployments inside your own infrastructure.

Everything is handled async: send your requirements by email or chat, receive a fixed-price quote, and get setup done through written instructions and a short screen recording. No calls needed.

Contact: [gr0kx0s@gmail.com](mailto:gr0kx0s@gmail.com)

## License

[MIT](LICENSE)
