// The only action TableMend shares with other agent websites: a read-only
// CSV audit. Repairs and exports are never shared — they stay on the
// TableMend page, where the visitor confirms them.
import { parseCSV, auditTable, proposeRepairs, SAMPLE_CSV } from "../engine.js";

export const actionDefinitions = [
  {
    name: "audit_table",
    effect: "read",
    availability: "bridge",
    // The audit returns only counts and a score for CSV text the caller
    // itself supplies (or the public sample), so any origin may call it.
    callerOrigins: ["*"],
    description: "Audit CSV text deterministically: health score 0-100 computed by code, issue counts with denominators, column types, and proposed repairs. With no csv_text, audits TableMend's public messy sample. Changes nothing.",
    inputSchema: {
      type: "object",
      properties: {
        csv_text: { type: "string", maxLength: 200000, description: "CSV text to audit. Omit for the public sample." },
      },
      additionalProperties: false,
    },
    execute(args) {
      const table = parseCSV(args?.csv_text?.trim() ? args.csv_text : SAMPLE_CSV);
      if (!table.rows.length) return { ok: false, reason: "That CSV has no data rows." };
      const audit = auditTable(table);
      return {
        ok: true,
        healthScore: audit.score,
        issueCounts: audit.counts,
        rowCount: audit.rowCount,
        columnCount: audit.columnCount,
        totalCells: audit.totalCells,
        columns: audit.columns.map(c => ({ name: c.name, type: c.type, missing: c.missing })),
        auditSummary: audit.summary,
        repairs: proposeRepairs(table, audit).map(({ cells, ...rest }) => rest),
      };
    },
  },
];

export function registerActions(actions) {
  for (const def of actionDefinitions) actions.register(def);
}
