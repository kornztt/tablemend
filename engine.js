// TableMend deterministic CSV engine. Pure functions, no network, no DOM.
// The health score is computed by this code only — never by a language model.
//
// Score definition (fixed, reproducible):
//   points = 6*missingCells + 10*duplicateExtraRows + 6*typeDriftCells
//          + 4*outlierCells + 2*formatCells
//   score  = clamp(round(100 - 100 * points / totalCells), 0, 100)
// where totalCells = dataRows * columns. A clean table scores 100.

export const SAMPLE_CSV = `order_id,customer,signup_date,plan,seats,monthly_fee,status
1001,Ada Lovelace,2026-01-05,Pro,12,240,active
1002,Grace Hopper,2026/01/07,Team,8,160,active
1003,Alan Turing,2026-01-09,Pro,4,80,Active
1004,Katherine Johnson,2026-01-11,Enterprise,22,600,active
1005,Dorothy Vaughan,,Team,6,120,active
1006,Mary Jackson,2026-01-15,Pro,three,60,active
1007,Edsger Dijkstra,2026-01-18,Team,10,$200.00,active
1008,Barbara Liskov,2026-01-20,Pro,5,100,ACTIVE
1009,Donald Knuth,2026-01-22,Enterprise,24,650,active
1010,Radia Perlman,2026-01-25,Team,9,180,
1011,Tim Berners-Lee,2026-01-27,Pro,7,140,active
1012,Vint Cerf,01/29/2026,Team,11,220,active
1003,Alan Turing,2026-01-09,Pro,4,80,Active
1013,Margaret Hamilton,2026-02-01,Enterprise,21,620,active
1014,Ken Thompson,2026-02-03,Pro,3,60,active
1015,Dennis Ritchie,2026-02-05,Team,14,280,active
1016,Frances Allen,2026-02-08,Pro,,90,active
1017,John McCarthy,2026-02-10,Team,6,120,active
1018,Marvin Minsky,2026-02-12,Enterprise,23,99999,active
1019,Claude Shannon,2026-02-14,Pro,8,160,active
1020,Leslie Lamport,2026-02-16,Team,12,240,active
1007,Edsger Dijkstra,2026-01-18,Team,10,$200.00,active
1021,Shafi Goldwasser,2026-02-18,Pro,5,100,active
1022,Silvio Micali,2026-02-20,Team,7,140,paused
`;

export function parseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  const src = String(text ?? "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); field = ""; rows.push(row); row = []; }
    else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const clean = rows.filter(r => r.some(v => v.trim() !== ""));
  if (!clean.length) return { headers: [], rows: [] };
  const headers = clean[0].map((h, i) => h.trim() || `column_${i + 1}`);
  const body = clean.slice(1).map(r => headers.map((_, i) => (r[i] ?? "").trim()));
  return { headers, rows: body };
}

export function toCSV(table) {
  const esc = v => /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  return [table.headers, ...table.rows].map(r => r.map(esc).join(",")).join("\n") + "\n";
}

const NUM_RE = /^-?\$?\d{1,3}(,\d{3})*(\.\d+)?%?$|^-?\$?\d+(\.\d+)?%?$/;
const DATE_RES = [/^\d{4}-\d{2}-\d{2}$/, /^\d{4}\/\d{2}\/\d{2}$/, /^\d{2}\/\d{2}\/\d{4}$/];

export function cellType(v) {
  if (v === "") return "missing";
  if (NUM_RE.test(v)) return "number";
  if (DATE_RES.some(r => r.test(v))) return "date";
  if (/^(true|false|yes|no)$/i.test(v)) return "boolean";
  return "text";
}

export function parseNumber(v) {
  const n = Number(String(v).replace(/[$,%]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function mode(values) {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0]?.[0];
}

export function normalizeDate(v) {
  let m = v.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[1]}-${m[2]}`;
  return v;
}

export function auditTable(table) {
  const { headers, rows } = table;
  const issues = []; // {kind,row,col,value,detail}
  const columns = headers.map((name, col) => {
    const values = rows.map(r => r[col]);
    const present = values.filter(v => v !== "");
    const types = present.map(cellType);
    const majority = mode(types);
    const majorityShare = present.length ? types.filter(t => t === majority).length / present.length : 0;
    const type = majorityShare >= 0.6 ? majority : "text";
    return { name, col, type, present: present.length, missing: values.length - present.length };
  });

  rows.forEach((r, row) => r.forEach((v, col) => {
    if (v === "") issues.push({ kind: "missing", row, col, value: v, detail: "empty cell" });
  }));

  const seen = new Map();
  rows.forEach((r, row) => {
    const key = r.join("");
    if (seen.has(key)) issues.push({ kind: "duplicate", row, col: -1, value: "", detail: `exact copy of row ${seen.get(key) + 1}` });
    else seen.set(key, row);
  });

  for (const c of columns) {
    const values = rows.map(r => r[c.col]);
    if (c.type === "number") {
      const nums = values.filter(v => cellType(v) === "number").map(parseNumber);
      const sorted = [...nums].sort((a, b) => a - b);
      const q1 = quantile(sorted, 0.25), q3 = quantile(sorted, 0.75), iqr = q3 - q1;
      const lo = q1 - 3 * iqr, hi = q3 + 3 * iqr; // far-outlier fence
      values.forEach((v, row) => {
        if (v === "") return;
        if (cellType(v) !== "number") {
          issues.push({ kind: "type", row, col: c.col, value: v, detail: `text in a numeric column` });
        } else {
          const n = parseNumber(v);
          if (/[$,%]/.test(v)) issues.push({ kind: "format", row, col: c.col, value: v, detail: "currency/percent formatting in a numeric cell" });
          if (iqr > 0 && (n < lo || n > hi)) issues.push({ kind: "outlier", row, col: c.col, value: v, detail: `outside IQR fence [${round2(lo)}, ${round2(hi)}]` });
        }
      });
      c.median = nums.length ? median(nums) : 0;
      c.fence = [lo, hi];
    } else if (c.type === "date") {
      values.forEach((v, row) => {
        if (v === "") return;
        if (cellType(v) !== "date") issues.push({ kind: "type", row, col: c.col, value: v, detail: "not a date in a date column" });
        else if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) issues.push({ kind: "format", row, col: c.col, value: v, detail: "date is not ISO yyyy-mm-dd" });
      });
      c.fill = mode(values.filter(v => cellType(v) === "date").map(normalizeDate)) ?? "";
    } else if (c.type === "text") {
      const present = values.filter(v => v !== "");
      const lowerMode = mode(present.map(v => v.toLowerCase()));
      const canonical = mode(present.filter(v => v.toLowerCase() === lowerMode));
      values.forEach((v, row) => {
        if (v !== "" && v.toLowerCase() === lowerMode && v !== canonical)
          issues.push({ kind: "format", row, col: c.col, value: v, detail: `inconsistent casing, most rows use "${canonical}"` });
      });
      c.fill = mode(present) ?? "";
      c.canonical = canonical;
      c.lowerMode = lowerMode;
    } else {
      c.fill = mode(values.filter(v => v !== "")) ?? "";
    }
  }

  const count = kind => issues.filter(i => i.kind === kind).length;
  const counts = {
    missing: count("missing"), duplicate: count("duplicate"), type: count("type"),
    outlier: count("outlier"), format: count("format"),
  };
  const totalCells = rows.length * headers.length;
  const points = 6 * counts.missing + 10 * counts.duplicate + 6 * counts.type + 4 * counts.outlier + 2 * counts.format;
  const score = totalCells ? Math.max(0, Math.min(100, Math.round(100 - 100 * points / totalCells))) : 100;
  return {
    score, counts, issues, columns,
    rowCount: rows.length, columnCount: headers.length, totalCells,
    summary: `${rows.length} rows × ${headers.length} columns (${totalCells} cells): ` +
      `${counts.missing} missing, ${counts.duplicate} duplicate rows, ${counts.type} type-drift cells, ` +
      `${counts.outlier} outliers, ${counts.format} format inconsistencies. Health score ${score}/100.`,
  };
}

function round2(n) { return Math.round(n * 100) / 100; }

export function proposeRepairs(table, audit = auditTable(table)) {
  const repairs = [];
  const byKind = k => audit.issues.filter(i => i.kind === k);
  const add = (id, kind, label, list) => {
    if (list.length) repairs.push({ id, kind, label, count: list.length, denominator: audit.totalCells, cells: list.map(i => ({ row: i.row, col: i.col })) });
  };
  // A column with no values at all has nothing to fill from: filling it with
  // "" would report a repair that changed nothing. Offer to drop it instead,
  // and keep its cells out of fill-missing. Never drop every column.
  const emptyCols = audit.rowCount && audit.columns.some(c => c.present > 0)
    ? audit.columns.filter(c => c.present === 0) : [];
  const emptyColSet = new Set(emptyCols.map(c => c.col));
  add("fill-missing", "missing", "Fill missing cells with the column median (numbers) or most common value",
    byKind("missing").filter(i => !emptyColSet.has(i.col)));
  if (emptyCols.length) repairs.push({
    id: "drop-empty-columns", kind: "missing",
    label: "Drop columns that are entirely empty (no values to fill from)",
    count: emptyCols.length, denominator: audit.columnCount,
    cells: emptyCols.map(c => ({ row: -1, col: c.col })),
  });
  add("drop-duplicates", "duplicate", "Remove exact duplicate rows (keep the first copy)", byKind("duplicate"));
  add("fix-type", "type", "Replace type-drift cells with the column median / most common value", byKind("type"));
  add("cap-outliers", "outlier", "Cap outliers to the IQR fence", byKind("outlier"));
  add("normalize-format", "format", "Normalize formats (plain numbers, ISO dates, consistent casing)", byKind("format"));
  return repairs;
}

export function applyRepairs(table, selectedIds) {
  const audit = auditTable(table);
  const selected = new Set(selectedIds);
  const receipt = [];
  let rows = table.rows.map(r => [...r]);
  const colInfo = audit.columns;

  const fillValue = col => {
    const c = colInfo[col];
    return c.type === "number" ? String(round2(c.median ?? 0)) : (c.fill ?? "");
  };

  const emptyCols = audit.rowCount && audit.columns.some(c => c.present > 0)
    ? audit.columns.filter(c => c.present === 0) : [];
  const emptyColSet = new Set(emptyCols.map(c => c.col));

  for (const issue of audit.issues) {
    if (issue.kind === "missing" && selected.has("fill-missing") && !emptyColSet.has(issue.col)) {
      rows[issue.row][issue.col] = fillValue(issue.col);
      receipt.push(`Row ${issue.row + 1}, ${table.headers[issue.col]}: filled missing cell with "${rows[issue.row][issue.col]}"`);
    }
    if (issue.kind === "type" && selected.has("fix-type")) {
      rows[issue.row][issue.col] = fillValue(issue.col);
      receipt.push(`Row ${issue.row + 1}, ${table.headers[issue.col]}: replaced "${issue.value}" with "${rows[issue.row][issue.col]}"`);
    }
    if (issue.kind === "outlier" && selected.has("cap-outliers")) {
      const [lo, hi] = colInfo[issue.col].fence;
      const capped = Math.min(hi, Math.max(lo, parseNumber(issue.value)));
      rows[issue.row][issue.col] = String(round2(capped));
      receipt.push(`Row ${issue.row + 1}, ${table.headers[issue.col]}: capped outlier ${issue.value} to ${rows[issue.row][issue.col]}`);
    }
    if (issue.kind === "format" && selected.has("normalize-format")) {
      const c = colInfo[issue.col];
      let next = issue.value;
      if (c.type === "number") next = String(parseNumber(issue.value));
      else if (c.type === "date") next = normalizeDate(issue.value);
      else if (c.type === "text") next = c.canonical;
      rows[issue.row][issue.col] = next;
      receipt.push(`Row ${issue.row + 1}, ${table.headers[issue.col]}: normalized "${issue.value}" to "${next}"`);
    }
  }
  if (selected.has("drop-duplicates")) {
    const dupRows = new Set(audit.issues.filter(i => i.kind === "duplicate").map(i => i.row));
    for (const r of [...dupRows].sort((a, b) => a - b))
      receipt.push(`Row ${r + 1}: removed exact duplicate row`);
    rows = rows.filter((_, i) => !dupRows.has(i));
  }
  let headers = [...table.headers];
  if (selected.has("drop-empty-columns") && emptyCols.length) {
    for (const c of emptyCols)
      receipt.push(`Column ${c.name}: dropped entirely empty column (no values to fill from)`);
    headers = headers.filter((_, i) => !emptyColSet.has(i));
    rows = rows.map(r => r.filter((_, i) => !emptyColSet.has(i)));
  }
  const repaired = { headers, rows };
  const after = auditTable(repaired);
  return { table: repaired, receipt, beforeScore: audit.score, afterScore: after.score, afterAudit: after };
}
