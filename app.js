// TableMend page state and operations. The page buttons and the agent's
// site actions call these same methods, so both follow one set of rules.
import { SAMPLE_CSV, parseCSV, toCSV, auditTable, proposeRepairs, applyRepairs } from "./engine.js";

const $ = id => (typeof document !== "undefined" ? document.getElementById(id) : null);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

class TableMendPage {
  constructor() {
    this.table = null;          // {headers, rows}
    this.audit = null;
    this.repairs = [];
    this.receipt = [];
    this.lastDiff = null;       // hunk view of the last apply: summary + touched rows only
    this.version = 0;           // bumps on every state change
    this.sourceName = "sample";
  }

  loadCSV(text, sourceName = "pasted CSV") {
    const table = parseCSV(text);
    if (!table.headers.length || !table.rows.length)
      return { ok: false, reason: "No data rows found. Paste CSV with a header row and at least one data row." };
    this.table = table;
    this.sourceName = sourceName;
    this.receipt = [];
    this.lastDiff = null;
    this.audit = auditTable(table);
    this.repairs = proposeRepairs(table, this.audit);
    this.version++;
    this.render();
    return { ok: true, ...this.stateSummary() };
  }

  stateSummary() {
    const peer = { name: "Agent Atlas", url: "https://agent-atlas-phi.vercel.app/" };
    if (!this.table) return { loaded: false, version: this.version, peer };
    return {
      loaded: true,
      source: this.sourceName,
      version: this.version,
      headers: this.table.headers,
      rowCount: this.table.rows.length,
      columnCount: this.table.headers.length,
      healthScore: this.audit.score,
      issueCounts: this.audit.counts,
      totalCells: this.audit.totalCells,
      auditSummary: this.audit.summary,
      repairsApplied: this.receipt.length,
      peer,
    };
  }

  auditCurrent(csvText) {
    if (typeof csvText === "string" && csvText.trim()) {
      const table = parseCSV(csvText);
      if (!table.rows.length) return { ok: false, reason: "That CSV has no data rows." };
      const audit = auditTable(table);
      return { ok: true, ...summarizeAudit(audit), repairs: proposeRepairs(table, audit).map(stripCells) };
    }
    if (!this.table) return { ok: false, reason: "No table is loaded yet. Ask the visitor to load the sample or paste a CSV." };
    return { ok: true, version: this.version, ...summarizeAudit(this.audit), repairs: this.repairs.map(stripCells) };
  }

  proposeCurrent() {
    if (!this.table) return { ok: false, reason: "No table is loaded yet." };
    return {
      ok: true, version: this.version, healthScore: this.audit.score,
      repairs: this.repairs.map(stripCells),
      note: "Repairs are proposals only. apply_repairs asks the visitor to confirm before changing anything.",
    };
  }

  // Read-only check used by the confirmation dialog before applyRepairs runs.
  checkApply(repairIds, expectedVersion) {
    if (!this.table) return { ok: false, reason: "No table is loaded yet." };
    if (expectedVersion !== undefined && expectedVersion !== this.version)
      return { ok: false, reason: `The table changed since the audit (version ${this.version}, expected ${expectedVersion}). Audit again before applying.` };
    const known = new Set(this.repairs.map(r => r.id));
    const ids = (repairIds?.length ? repairIds : [...known]).filter(id => known.has(id));
    if (!ids.length) return { ok: false, reason: "None of those repair ids match the current proposals." };
    const preview = applyRepairs(this.table, ids);
    return {
      ok: true, repairIds: ids,
      details: this.repairs.filter(r => ids.includes(r.id))
        .map(r => `${r.label} — ${r.count} of ${r.denominator} cells`),
      beforeScore: preview.beforeScore, afterScore: preview.afterScore,
      rowsBefore: this.table.rows.length, rowsAfter: preview.table.rows.length,
    };
  }

  applySelected(repairIds, expectedVersion) {
    const check = this.checkApply(repairIds, expectedVersion);
    if (!check.ok) return check;
    const rowsBefore = this.table.rows.length;
    const result = applyRepairs(this.table, check.repairIds);
    this.lastDiff = buildDiffHunks(result.receipt, {
      beforeScore: result.beforeScore, afterScore: result.afterScore,
      rowsBefore, rowsAfter: result.table.rows.length,
    });
    this.table = result.table;
    this.receipt = result.receipt;
    this.audit = result.afterAudit;
    this.repairs = proposeRepairs(this.table, this.audit);
    this.version++;
    this.render(new Set(result.receipt.length ? fixedCells(result) : []));
    return {
      ok: true, version: this.version,
      beforeScore: result.beforeScore, afterScore: result.afterScore,
      changes: result.receipt.length, receipt: result.receipt,
      rowCount: this.table.rows.length,
    };
  }

  exportCSV() {
    if (!this.table) return { ok: false, reason: "No table is loaded yet." };
    return { ok: true, filename: "tablemend-clean.csv", csv: toCSV(this.table), rowCount: this.table.rows.length, healthScore: this.audit.score };
  }

  download(filename, text, type = "text/csv") {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  render(fixed = new Set()) {
    if (typeof document === "undefined" || !$("preview")) return;
    const { audit, table } = this;
    $("score-value").textContent = audit.score;
    const arc = $("gauge-arc");
    arc.style.strokeDashoffset = String(267 * (1 - audit.score / 100));
    arc.style.stroke = audit.score >= 85 ? "var(--good)" : audit.score >= 60 ? "var(--amber)" : "var(--bad)";
    $("score-label").textContent = audit.score >= 85 ? "healthy table" : audit.score >= 60 ? "needs mending" : "messy table";
    $("score-summary").textContent = audit.summary;

    const bad = new Map();
    for (const i of audit.issues) if (i.col >= 0) bad.set(`${i.row}:${i.col}`, i);
    const dupRows = new Set(audit.issues.filter(i => i.kind === "duplicate").map(i => i.row));
    const shown = table.rows.slice(0, 30);
    $("preview").innerHTML =
      `<thead><tr>${table.headers.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>` +
      shown.map((r, ri) => `<tr class="${dupRows.has(ri) ? "dup" : ""}">` + r.map((v, ci) => {
        const issue = bad.get(`${ri}:${ci}`);
        const cls = issue ? "bad" : fixed.has(`${ri}:${ci}`) ? "fixed" : "";
        const title = issue ? ` title="${esc(issue.kind)}: ${esc(issue.detail)}"` : "";
        return `<td class="${cls}"${title}>${esc(v) || "∅"}</td>`;
      }).join("") + "</tr>").join("") + "</tbody>";
    $("preview-note").textContent =
      `Showing ${shown.length} of ${table.rows.length} rows. Red cells are problems found by the deterministic audit; hover for the reason.` +
      (dupRows.size ? " Struck-through rows are exact duplicates." : "");

    $("repair-list").innerHTML = this.repairs.length ? this.repairs.map(r => `
      <li><input type="checkbox" id="repair-${r.id}" value="${r.id}" checked>
      <label for="repair-${r.id}"><strong>${esc(r.kind)}</strong> — ${esc(r.label)}</label>
      <span class="count">${r.count} / ${r.denominator} cells</span></li>`).join("")
      : `<li>No repairs proposed — this table is already clean. 🎉</li>`;
    $("apply-btn").disabled = !this.repairs.length;
    $("export-btn").disabled = false;
    $("receipt-btn").disabled = !this.receipt.length;
    const receiptEl = $("receipt");
    receiptEl.hidden = !this.receipt.length;
    receiptEl.innerHTML = this.lastDiff ? renderDiffHunks(this.lastDiff) : "";
    $("audit-status").textContent = `Audited ${this.sourceName}: score ${audit.score}/100.`;
  }
}

function summarizeAudit(audit) {
  return {
    healthScore: audit.score, issueCounts: audit.counts,
    rowCount: audit.rowCount, columnCount: audit.columnCount, totalCells: audit.totalCells,
    columns: audit.columns.map(c => ({ name: c.name, type: c.type, missing: c.missing })),
    auditSummary: audit.summary,
  };
}
function stripCells(r) { const { cells, ...rest } = r; return rest; }

// Hunk view of a repair receipt (diff2html-style): a summary line on top,
// only touched rows expanded, untouched rows folded into one counted line.
// Receipt lines are the record; this only groups them, never invents changes.
export function buildDiffHunks(receipt, { beforeScore, afterScore, rowsBefore, rowsAfter }) {
  const groups = new Map();   // row number (or "column") -> receipt lines
  for (const line of receipt) {
    const m = line.match(/^Row (\d+)\b/);
    const key = m ? `Row ${m[1]}` : "Columns";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }
  const touchedRows = [...groups.keys()].filter(k => k.startsWith("Row ")).length;
  return {
    changes: receipt.length, beforeScore, afterScore, rowsBefore, rowsAfter,
    touchedRows, foldedRows: Math.max(0, rowsBefore - touchedRows),
    hunks: [...groups.entries()]
      .sort(([a], [b]) => (parseInt(a.slice(4)) || 1e9) - (parseInt(b.slice(4)) || 1e9))
      .map(([title, lines]) => ({ title, lines })),
  };
}
function renderDiffHunks(d) {
  const head = `<strong>Repair receipt — ${d.changes} changes · health ${d.beforeScore} → ${d.afterScore} · rows ${d.rowsBefore} → ${d.rowsAfter}</strong>` +
    `<div class="diff-fold">Only changed rows are shown below; ${d.foldedRows} unchanged row${d.foldedRows === 1 ? "" : "s"} folded.</div>`;
  return head + d.hunks.map(h =>
    `<div class="diff-hunk"><span class="diff-row">${esc(h.title)}</span>` +
    h.lines.map(l => `<div class="diff-line">• ${esc(l)}</div>`).join("") + `</div>`).join("");
}
function fixedCells() { return []; } // receipt text is the record; green flash handled by re-audit

export const page = new TableMendPage();
export const App = { page };

if (typeof document !== "undefined" && $("csv-input")) {
  $("csv-input").value = SAMPLE_CSV;
  page.loadCSV(SAMPLE_CSV, "the built-in messy sample");
  $("load-sample").addEventListener("click", () => {
    $("csv-input").value = SAMPLE_CSV;
    page.loadCSV(SAMPLE_CSV, "the built-in messy sample");
  });
  $("audit-btn").addEventListener("click", () => {
    const r = page.loadCSV($("csv-input").value, "pasted CSV");
    if (!r.ok) $("audit-status").textContent = r.reason;
  });
  $("file-input").addEventListener("change", async e => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    $("csv-input").value = text;
    page.loadCSV(text, file.name);
  });
  $("apply-btn").addEventListener("click", async () => {
    const ids = [...document.querySelectorAll("#repair-list input:checked")].map(i => i.value);
    const { confirmApply } = await import("./confirm.js");
    const check = page.checkApply(ids, page.version);
    if (!check.ok) { $("audit-status").textContent = check.reason; return; }
    if (await confirmApply(check)) page.applySelected(ids, page.version);
  });
  $("export-btn").addEventListener("click", () => {
    const r = page.exportCSV();
    if (r.ok) page.download(r.filename, r.csv);
  });
  $("receipt-btn").addEventListener("click", () => {
    page.download("tablemend-receipt.txt",
      `TableMend repair receipt\nHealth score now ${page.audit.score}/100\n\n` +
      page.receipt.map(l => "- " + l).join("\n") + "\n", "text/plain");
  });
  $("network-url").textContent = new URL("tablemend", location.href).href;
}
