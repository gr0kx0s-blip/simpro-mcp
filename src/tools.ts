import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SimproClient, ListQuery } from "./client.js";
import { companyPath } from "./client.js";
import type { SimproConfig } from "./config.js";
import { toErrorMessage } from "./errors.js";
import { runDoctor } from "./doctor.js";

export type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

export function ok(data: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

export function fail(err: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify({ error: toErrorMessage(err) }, null, 2) }], isError: true };
}

export async function guard(fn: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await fn();
  } catch (e) {
    return fail(e);
  }
}

export const companyIdSchema = z.number().int().min(0).optional().describe("simPRO company ID. Single-company builds use 0. Defaults to SIMPRO_COMPANY_ID or 0.");
export const pageSchema = z.number().int().min(1).optional().describe("Page number (simPRO query parameter page, default 1).");
export const pageSizeSchema = z.number().int().min(1).max(250).optional().describe("Results per page (simPRO query parameter pageSize, default 30, max 250).");
export const columnsSchema = z.array(z.string().min(1)).optional().describe("Optional simPRO columns to return (query parameter columns). Without it simPRO returns only the default columns.");
export const orderbySchema = z.string().optional().describe("simPRO orderby, e.g. -ID for descending.");
export const filtersSchema = z
  .record(z.union([z.string(), z.number(), z.boolean()]))
  .optional()
  .describe("simPRO field filters as query parameters, e.g. {\"Stage\": \"Progress\", \"DateIssued\": \"ge(2026-01-01)\"}. Operators: lt, le, gt, ge, ne, between, in, % wildcard.");

export const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

export function resolveCompany(cfg: SimproConfig, companyId?: number): number {
  return companyId ?? cfg.defaultCompanyId;
}

export function listQuery(a: { page?: number; page_size?: number; columns?: string[]; orderby?: string; filters?: Record<string, string | number | boolean> }): ListQuery {
  return { page: a.page, pageSize: a.page_size, columns: a.columns, orderby: a.orderby, filters: a.filters };
}

const listArgs = {
  company_id: companyIdSchema,
  page: pageSchema,
  page_size: pageSizeSchema,
  columns: columnsSchema,
  orderby: orderbySchema,
  filters: filtersSchema,
};

/** Core (free) tools: basic read-only access + doctor. */
export function registerCoreTools(server: McpServer, client: SimproClient, cfg: SimproConfig): void {
  server.registerTool(
    "list_companies",
    {
      title: "List companies",
      description: "List companies on the simPRO build (GET /api/v1.0/companies/). Single-company builds return company ID 0.",
      inputSchema: {
        columns: columnsSchema,
        orderby: orderbySchema,
        filters: filtersSchema,
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (a) =>
      guard(async () => {
        const res = await client.request<unknown[]>("GET", "/api/v1.0/companies/", {
          query: { columns: a.columns?.length ? a.columns.join(",") : undefined, orderby: a.orderby, ...(a.filters ?? {}) },
          ctx: { tool: "list_companies" },
        });
        return ok({ companies: res.data });
      }),
  );

  server.registerTool(
    "list_jobs",
    {
      title: "List jobs",
      description:
        "List jobs for a company (GET /api/v1.0/companies/{companyID}/jobs/) with pagination. Default columns are ID, Description, Total; pass columns (e.g. [\"ID\",\"Name\",\"Stage\",\"Status\",\"Customer\",\"Site\",\"Totals\"]) for more.",
      inputSchema: listArgs,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (a) =>
      guard(async () => {
        const cid = resolveCompany(cfg, a.company_id);
        const page = await client.list(companyPath(cid, "/jobs/"), listQuery(a), { tool: "list_jobs" }, cid);
        return ok({ company_id: cid, ...page });
      }),
  );

  server.registerTool(
    "get_job",
    {
      title: "Get job",
      description:
        "Retrieve one job (GET /api/v1.0/companies/{companyID}/jobs/{jobID}), including Stage, Status, Total and Totals (MaterialsCost / ResourcesCost with Actual, Committed, Estimate). Optionally include sections and timeline.",
      inputSchema: {
        job_id: z.number().int().min(0).describe("Job ID."),
        company_id: companyIdSchema,
        columns: columnsSchema,
        include_sections: z.boolean().optional().describe("Also fetch GET .../jobs/{jobID}/sections/."),
        include_timeline: z.boolean().optional().describe("Also fetch GET .../jobs/{jobID}/timelines/."),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (a) =>
      guard(async () => {
        const cid = resolveCompany(cfg, a.company_id);
        const ctx = { tool: "get_job" };
        const job = await client.get(companyPath(cid, "/jobs/" + a.job_id), ctx, cid, a.columns);
        const out: Record<string, unknown> = { company_id: cid, job };
        if (a.include_sections) out.sections = (await client.list(companyPath(cid, "/jobs/" + a.job_id + "/sections/"), { pageSize: 250 }, ctx, cid)).items;
        if (a.include_timeline) out.timeline = (await client.list(companyPath(cid, "/jobs/" + a.job_id + "/timelines/"), { pageSize: 250 }, ctx, cid)).items;
        return ok(out);
      }),
  );

  server.registerTool(
    "list_quotes",
    {
      title: "List quotes",
      description: "List quotes for a company (GET /api/v1.0/companies/{companyID}/quotes/) with pagination and filters.",
      inputSchema: listArgs,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (a) =>
      guard(async () => {
        const cid = resolveCompany(cfg, a.company_id);
        const page = await client.list(companyPath(cid, "/quotes/"), listQuery(a), { tool: "list_quotes" }, cid);
        return ok({ company_id: cid, ...page });
      }),
  );

  server.registerTool(
    "get_quote",
    {
      title: "Get quote",
      description: "Retrieve one quote (GET /api/v1.0/companies/{companyID}/quotes/{quoteID}), including Stage, CustomerStage, IsClosed, DateIssued, Total and Totals.",
      inputSchema: {
        quote_id: z.number().int().min(0).describe("Quote ID."),
        company_id: companyIdSchema,
        columns: columnsSchema,
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (a) =>
      guard(async () => {
        const cid = resolveCompany(cfg, a.company_id);
        const quote = await client.get(companyPath(cid, "/quotes/" + a.quote_id), { tool: "get_quote" }, cid, a.columns);
        return ok({ company_id: cid, quote });
      }),
  );

  server.registerTool(
    "doctor",
    {
      title: "Doctor",
      description: "Run the simPRO connection diagnostic: configuration, auth, connectivity to GET /api/v1.0/companies/ and read-only guard status. Never reveals the token.",
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () =>
      guard(async () => {
        const report = await runDoctor(cfg, client);
        return { content: [{ type: "text", text: report.text }], isError: !report.ok };
      }),
  );
}
