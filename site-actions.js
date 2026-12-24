// Site actions: the only page functions the agent network may call.
// Effects are fixed here; the model cannot change them. Raw table rows are
// never returned — only audit summaries with denominators.
import { page } from "./app.js";

export const actionDefinitions = [
  {
    name: "get_table_state",
    effect: "read",
    description: "Read the current table's state: source, headers, row/column counts, deterministic health score, issue counts with denominators, and a version number. Returns no raw rows. Call this first.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({ ok: true, ...page.stateSummary() }),
  },
  {
    name: "audit_table",
    effect: "read",
    description: "Audit a table deterministically and return its health score (0-100, computed by code), issue counts (missing, duplicate rows, type drift, outliers, format) with denominators, column types, and proposed repairs. With no argument it audits the table loaded on this page; with csv_text it audits that CSV without changing the page. This is also the only action shared with other agent websites through the bridge.",
    inputSchema: {
      type: "object",
      properties: {
        csv_text: { type: "string", maxLength: 200000, description: "Optional CSV text to audit instead of the loaded table." },
      },
      additionalProperties: false,
    },
    execute: args => page.auditCurrent(args?.csv_text),
  },
  {
    name: "propose_repairs",
    effect: "read",
    description: "List the repair proposals for the loaded table (id, kind, what it does, affected cells out of total cells). Proposals only — nothing changes. Call before apply_repairs.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => page.proposeCurrent(),
  },
  {
    name: "apply_repairs",
    effect: "irreversible",
    description: "Apply the named repair proposals to the loaded table. The visitor is asked to confirm in a dialog before anything changes; if they decline, nothing happens. Pass repair_ids from propose_repairs and expected_version from the latest get_table_state/audit_table result.",
    inputSchema: {
      type: "object",
      properties: {
        repair_ids: {
          type: "array", items: { type: "string" }, maxItems: 10,
          description: "Repair ids to apply, from propose_repairs. Omit to apply all current proposals.",
        },
        expected_version: {
          type: "integer", minimum: 0,
          description: "The table version from the latest read, so the visitor never confirms a stale table.",
        },
      },
      additionalProperties: false,
    },
    execute: args => page.applySelected(args?.repair_ids, args?.expected_version),
    check: args => page.checkApply(args?.repair_ids, args?.expected_version),
  },
  {
    name: "export_clean_csv",
    effect: "write",
    description: "Call it only when the visitor asks. Return the current table as clean CSV text (after any confirmed repairs) plus its health score, so the visitor can save it. The page also has an Export button that downloads the same file.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => {
      const r = page.exportCSV();
      if (!r.ok) return r;
      // Keep tool results small: cap the CSV the model sees.
      const capped = r.csv.length > 20000;
      return { ...r, csv: capped ? r.csv.slice(0, 20000) : r.csv, truncated: capped };
    },
  },
];

export function registerActions(actions) {
  for (const def of actionDefinitions) actions.register(def);
}
