/**
 * Local mock of the simPRO REST API v1.0, shaped after the official Swagger 2.0 spec
 * (https://developer.simprogroup.com/apidoc/swagger.json, info.version "v1.0").
 * - Authorization: Bearer <token>
 * - default list columns as in the spec (jobs/quotes: ID, Description, Total)
 * - columns= query parameter, field filters with operators (in, ne, le, ge, between)
 * - pagination headers Result-Total, Result-Pages, Result-Count (default pageSize 30, max 250)
 * - error body { errors: [{ path, message, value }] }
 * - POST leads/ and jobs/{jobID}/notes/ returning 201
 * - simulation: tokens "rate-limited" (429 + Retry-After), "always-429", "forbidden"; ?simulate=429 on any request
 */
import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import type { AddressInfo } from "node:net";

type Rec = Record<string, any>;

export interface RecordedRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  auth: string | undefined;
  body: unknown;
}

export const MOCK_TOKEN = "test-token-abc123";

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

const cost = (Estimate: number, Actual: number, Committed = 0) => ({ Actual, Committed, Estimate, Revised: Estimate, Revized: Estimate });

function job(ID: number, Name: string, Stage: string, matEst: number, matAct: number, resEst: number, resAct: number): Rec {
  return {
    ID,
    Type: "Service",
    Name,
    Description: "Fault/Request See customer's email.",
    Stage,
    Status: { ID: 1, Name: Stage === "Progress" ? "Job: In Progress" : "Job: New", Color: "#fff" },
    Customer: { ID: 10 + (ID % 3), Type: "Company", CompanyName: "Customer " + (ID % 3) + " Pty Ltd", GivenName: "", FamilyName: "" },
    Site: { ID: 20 + (ID % 2), Name: "Site " + (ID % 2) },
    DateIssued: daysAgo(30 + ID),
    Total: { ExTax: 5000 + ID, Tax: 500, IncTax: 5500 + ID },
    Totals: {
      MaterialsCost: cost(matEst, matAct),
      ResourcesCost: { Total: cost(resEst, resAct), Labor: cost(resEst, resAct), LaborHours: cost(10, 12) },
      GrossMargin: 25.5,
      NettMargin: 20,
    },
  };
}

function quote(ID: number, Stage: string, CustomerStage: string, IsClosed: boolean, issuedDaysAgo: number, exTax: number): Rec {
  return {
    ID,
    Name: "Quote " + ID,
    Description: "Quote description " + ID,
    Stage,
    CustomerStage,
    IsClosed,
    DateIssued: daysAgo(issuedDaysAgo),
    DateModified: daysAgo(Math.max(0, issuedDaysAgo - 2)) + "T10:00:00+10:00",
    ValidityDays: 30,
    Customer: { ID: 11, Type: "Company", CompanyName: "Customer 1 Pty Ltd", GivenName: "", FamilyName: "" },
    Site: { ID: 20, Name: "Site 0" },
    Salesperson: { ID: 5, Name: "Sam Sales", Type: "employee", TypeId: 5 },
    Total: { ExTax: exTax, Tax: exTax * 0.1, IncTax: exTax * 1.1 },
  };
}

export function seedData() {
  return {
    companies: [
      { ID: 0, Name: "Acme Electrical Services" },
      { ID: 2, Name: "Acme HVAC" },
    ],
    jobs: [
      job(101, "Switchboard upgrade", "Progress", 1000, 1400, 500, 700), // over: est 1500, act 2100 (+40%)
      job(102, "Office fit-out", "Progress", 2000, 2050, 1000, 1000), // +1.7%
      job(103, "Lighting retrofit", "Complete", 800, 600, 400, 300), // under
      job(104, "Emergency callout", "Pending", 0, 150, 0, 0), // no estimate, actual > 0
      job(105, "Old archived job", "Archived", 100, 900, 0, 0), // over but archived
      job(106, "Data cabling", "Invoiced", 300, 300, 200, 450), // over but invoiced
    ] as Rec[],
    quotes: [
      quote(201, "Complete", "Pending", false, 45, 12000), // stalled
      quote(202, "InProgress", "New", false, 20, 3000), // stalled
      quote(203, "Complete", "Pending", false, 3, 8000), // too recent
      quote(204, "Approved", "Accepted", false, 60, 5000), // approved
      quote(205, "Complete", "Declined", false, 50, 2000), // declined
      quote(206, "Complete", "Pending", true, 90, 1000), // closed
    ] as Rec[],
    leads: [
      { ID: 301, LeadName: "Warehouse lighting", Customer: { ID: 11, Type: "Company", CompanyName: "Customer 1 Pty Ltd", GivenName: "", FamilyName: "" }, Site: { ID: 20, Name: "Site 0" }, Stage: "Open", DateCreated: daysAgo(5) },
      { ID: 302, LeadName: "Home EV charger", Customer: { ID: 12, Type: "Individual", CompanyName: "", GivenName: "Jane", FamilyName: "Doe" }, Site: { ID: 21, Name: "Site 1" }, Stage: "Open", DateCreated: daysAgo(2) },
    ] as Rec[],
    customerCompanies: [
      { ID: 10, Type: "Company", CompanyName: "Customer 0 Pty Ltd" },
      { ID: 11, Type: "Company", CompanyName: "Customer 1 Pty Ltd" },
    ],
    customerIndividuals: [{ ID: 12, Type: "Individual", GivenName: "Jane", FamilyName: "Doe" }],
    sites: [
      { ID: 20, Name: "Site 0" },
      { ID: 21, Name: "Site 1" },
    ],
    invoices: [
      { ID: 10001, Type: "TaxInvoice", Customer: { ID: 11, Type: "Company", CompanyName: "Customer 1 Pty Ltd", GivenName: "", FamilyName: "" }, Jobs: [{ ID: 103 }], RecurringInvoice: null, Total: { ExTax: 900, IncTax: 990, Tax: 90, BalanceDue: 990 }, IsPaid: false },
    ],
    schedules: [
      { ID: 401, Type: "job", Reference: "101-1", TotalHours: 4, Staff: { ID: 7, Name: "Tech One", Type: "employee", TypeId: 7 }, Date: daysAgo(1), Blocks: [], Project: "Switchboard upgrade" },
      { ID: 402, Type: "quote", Reference: "201-1", TotalHours: 1, Staff: { ID: 7, Name: "Tech One", Type: "employee", TypeId: 7 }, Date: daysAgo(3), Blocks: [], Project: "Quote 201" },
    ],
    jobNotes: [] as Rec[],
    sections: [{ ID: 1, Name: "Main section", Description: "", DisplayOrder: 0 }],
    timelines: [{ Type: "Job Created", Message: "Job created", Staff: { ID: 5, Name: "Sam Sales", Type: "employee", TypeId: 5 }, Date: daysAgo(30) }],
  };
}

const DEFAULT_COLUMNS: Record<string, string[] | null> = {
  jobs: ["ID", "Description", "Total"],
  quotes: ["ID", "Description", "Total"],
  leads: ["ID", "Customer", "Site"],
  customerCompanies: ["ID", "Type", "CompanyName"],
  customerIndividuals: ["ID", "Type", "GivenName", "FamilyName"],
  sites: ["ID", "Name"],
  invoices: ["ID", "Type", "Customer", "Jobs", "RecurringInvoice", "Total", "IsPaid"],
  schedules: ["ID", "Type", "Reference", "TotalHours", "Staff", "Date", "Blocks", "Project"],
};

function pick(obj: Rec, columns: string[]): Rec {
  const out: Rec = {};
  for (const c of columns) {
    const parts = c.split(".");
    let src: any = obj;
    for (const p of parts) src = src?.[p];
    if (src === undefined) continue;
    let dst = out;
    for (let i = 0; i < parts.length - 1; i++) dst = dst[parts[i]] ??= {};
    dst[parts[parts.length - 1]] = src;
  }
  return out;
}

function matchFilter(value: any, expr: string): boolean {
  const v = value === undefined || value === null ? "" : String(value);
  let m: RegExpMatchArray | null;
  if ((m = expr.match(/^in\((.*)\)$/))) return m[1].split(",").map((s) => s.trim().toLowerCase()).includes(v.toLowerCase());
  if ((m = expr.match(/^ne\((.*)\)$/))) return v.toLowerCase() !== m[1].toLowerCase();
  if ((m = expr.match(/^between\((.*),(.*)\)$/))) return v >= m[1] && v <= m[2];
  if ((m = expr.match(/^le\((.*)\)$/))) return v <= m[1];
  if ((m = expr.match(/^ge\((.*)\)$/))) return v >= m[1];
  if ((m = expr.match(/^lt\((.*)\)$/))) return v < m[1];
  if ((m = expr.match(/^gt\((.*)\)$/))) return v > m[1];
  if (expr === "true" || expr === "false") return String(Boolean(value)) === expr;
  return v.toLowerCase() === expr.toLowerCase();
}

const RESERVED = new Set(["columns", "page", "pageSize", "orderby", "search", "limit", "simulate"]);

export class MockSimpro {
  readonly requests: RecordedRequest[] = [];
  data = seedData();
  private server: Server;
  private nextLeadId = 400;
  private nextNoteId = 900;
  url = "";

  constructor() {
    this.server = createServer((req, res) => this.handle(req, res).catch((e) => this.send(res, 500, { errors: [{ path: null, message: String(e), value: null }] })));
  }

  async start(): Promise<string> {
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", () => r()));
    this.url = "http://127.0.0.1:" + (this.server.address() as AddressInfo).port;
    return this.url;
  }

  async stop(): Promise<void> {
    await new Promise<void>((r) => this.server.close(() => r()));
  }

  writes(): RecordedRequest[] {
    return this.requests.filter((r) => r.method !== "GET");
  }

  reset(): void {
    this.requests.length = 0;
    this.data = seedData();
  }

  private send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(body === undefined ? "" : JSON.stringify(body));
  }

  private err(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}) {
    this.send(res, status, { errors: [{ path: null, message, value: null }] }, headers);
  }

  private list(res: ServerResponse, rows: Rec[], key: string, q: URLSearchParams) {
    let out = rows.slice();
    for (const [k, v] of q.entries()) {
      if (RESERVED.has(k)) continue;
      if (k === "JobID") out = out.filter((r) => r.Type === "job" && String(r.Reference).split("-")[0] === v);
      else if (k === "QuoteID") out = out.filter((r) => r.Type === "quote" && String(r.Reference).split("-")[0] === v);
      else out = out.filter((r) => matchFilter(k.includes(".") ? k.split(".").reduce((a: any, p) => a?.[p], r) : r[k], v));
    }
    const orderby = q.get("orderby");
    if (orderby) {
      const desc = orderby.startsWith("-");
      const col = desc ? orderby.slice(1) : orderby;
      out.sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (desc ? -1 : 1));
    }
    const pageSize = Math.min(250, Math.max(1, Number(q.get("pageSize") ?? 30)));
    const page = Math.max(1, Number(q.get("page") ?? 1));
    const total = out.length;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const slice = out.slice((page - 1) * pageSize, page * pageSize);
    const cols = q.get("columns") ? q.get("columns")!.split(",").map((s) => s.trim()) : DEFAULT_COLUMNS[key];
    const body = cols ? slice.map((r) => pick(r, cols)) : slice;
    this.send(res, 200, body, { "Result-Total": String(total), "Result-Pages": String(pages), "Result-Count": String(slice.length) });
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const u = new URL(req.url ?? "/", "http://localhost");
    const path = u.pathname;
    const q = u.searchParams;
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body: unknown = undefined;
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    }
    const method = (req.method ?? "GET").toUpperCase();
    const auth = req.headers.authorization;
    this.requests.push({ method, path, query: Object.fromEntries(q.entries()), auth, body });

    const token = auth?.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token) return this.err(res, 401, "Invalid credentials.");
    if (token === "forbidden") return this.err(res, 403, "Forbidden.");
    if (token !== MOCK_TOKEN && token !== "rate-limited" && token !== "always-429") return this.err(res, 401, "Invalid credentials.");
    if (token === "always-429" || q.get("simulate") === "429") return this.err(res, 429, "Too many requests.", { "Retry-After": "0" });
    if (token === "rate-limited") {
      const n = this.requests.filter((r) => r.auth === "Bearer rate-limited").length;
      if (n <= 2) return this.err(res, 429, "Too many requests.", { "Retry-After": "0" });
    }

    let m: RegExpMatchArray | null;
    if (method === "GET" && path === "/api/v1.0/companies/") return this.send(res, 200, this.data.companies);

    if ((m = path.match(/^\/api\/v1\.0\/companies\/(\d+)\/(.*)$/))) {
      const companyId = Number(m[1]);
      if (!this.data.companies.some((c) => c.ID === companyId)) return this.err(res, 404, "Company not found.");
      const rest = m[2];
      const d = this.data;

      const lists: Record<string, [Rec[], string]> = {
        "jobs/": [d.jobs, "jobs"],
        "quotes/": [d.quotes, "quotes"],
        "leads/": [d.leads, "leads"],
        "customers/companies/": [d.customerCompanies, "customerCompanies"],
        "customers/individuals/": [d.customerIndividuals, "customerIndividuals"],
        "sites/": [d.sites, "sites"],
        "invoices/": [d.invoices, "invoices"],
        "schedules/": [d.schedules, "schedules"],
      };
      if (method === "GET" && lists[rest]) return this.list(res, lists[rest][0], lists[rest][1], q);

      if ((m = rest.match(/^jobs\/(\d+)$/)) && method === "GET") {
        const j = d.jobs.find((x) => x.ID === Number(m![1]));
        return j ? this.send(res, 200, q.get("columns") ? pick(j, q.get("columns")!.split(",")) : j) : this.err(res, 404, "Job not found.");
      }
      if ((m = rest.match(/^quotes\/(\d+)$/)) && method === "GET") {
        const x = d.quotes.find((y) => y.ID === Number(m![1]));
        return x ? this.send(res, 200, x) : this.err(res, 404, "Quote not found.");
      }
      if ((m = rest.match(/^leads\/(\d+)$/)) && method === "GET") {
        const x = d.leads.find((y) => y.ID === Number(m![1]));
        return x ? this.send(res, 200, x) : this.err(res, 404, "Lead not found.");
      }
      if ((m = rest.match(/^jobs\/(\d+)\/(sections|timelines|notes)\/$/)) && method === "GET") {
        if (!d.jobs.some((x) => x.ID === Number(m![1]))) return this.err(res, 404, "Job not found.");
        const rows = m[2] === "sections" ? d.sections : m[2] === "timelines" ? d.timelines : d.jobNotes.filter((n) => n.JobID === Number(m![1]));
        return this.list(res, rows, "misc", q);
      }
      if (method === "POST" && rest === "leads/") {
        const b = body as Rec;
        const errs: Rec[] = [];
        if (!b || typeof b !== "object") errs.push({ path: null, message: "Body must be an object", value: null });
        else {
          if (typeof b.Customer !== "number") errs.push({ path: "/Customer", message: "Required", value: b.Customer ?? null });
          if (typeof b.Site !== "number") errs.push({ path: "/Site", message: "Required", value: b.Site ?? null });
          const allowed = ["LeadName", "Customer", "CustomerContact", "AdditionalContacts", "Site", "SiteContact", "Stage", "FollowUpDate", "Description", "Notes", "CostCenter", "Tags", "Salesperson", "ProjectManager", "Status", "Forecast", "AutoAdjustStatus"];
          for (const k of Object.keys(b)) if (!allowed.includes(k)) errs.push({ path: "/" + k, message: "Unknown column.", value: b[k] });
        }
        if (errs.length) return this.send(res, 422, { errors: errs });
        const lead = { ID: this.nextLeadId++, LeadName: b.LeadName ?? "", Customer: { ID: b.Customer }, Site: { ID: b.Site }, Stage: "Open", DateCreated: new Date().toISOString() };
        d.leads.push({ ...lead, Customer: { ID: b.Customer, Type: "Company", CompanyName: "x", GivenName: "", FamilyName: "" }, Site: { ID: b.Site, Name: "x" } });
        return this.send(res, 201, lead);
      }
      if ((m = rest.match(/^jobs\/(\d+)\/notes\/$/)) && method === "POST") {
        if (!d.jobs.some((x) => x.ID === Number(m![1]))) return this.err(res, 404, "Job not found.");
        const b = body as Rec;
        if (!b || typeof b !== "object" || (!b.Note && !b.Subject)) return this.send(res, 422, { errors: [{ path: "/Note", message: "Required", value: null }] });
        const note = { ID: this.nextNoteId++, JobID: Number(m[1]), Subject: b.Subject ?? null, Note: b.Note ?? null, DateCreated: new Date().toISOString(), Visibility: { Customer: b.Visibility?.Customer ?? false, Admin: true }, Attachments: [], Reference: null };
        d.jobNotes.push(note);
        return this.send(res, 201, note);
      }
      // Any other write is recorded and answered, so tests can detect unexpected writes.
      if (method !== "GET") return this.send(res, 204, undefined);
    }
    return this.err(res, 404, "Not found.");
  }
}
