// Peer call: TableMend asks one declared peer, Agent Atlas, to search the
// agentic-web directory for a data-analysis site that can take the cleaned
// table further. The visitor consents first, in a dialog that shows the
// exact payload. Only the audit summary (health score and issue counts with
// denominators) is sent — never raw rows, headers, or cell values.
// A failed call is reported once, never retried automatically, and never
// affects the repair flow on this page.
import { page } from "./app.js";

export const PEER = {
  name: "Agent Atlas",
  origin: "https://agent-atlas-phi.vercel.app",
  networkUrl: "https://agent-atlas-phi.vercel.app/agent_atlas",
  mcpUrl: "https://agent-atlas-phi.vercel.app/api/mcp",
  tool: "search_directory",
};

// Human-readable audit summary: score and counts, every count with its
// denominator. No headers, no cell values, no raw rows.
export function auditSummaryText(audit) {
  const c = audit.counts;
  return [
    `health score ${audit.score}/100`,
    `missing ${c.missing} of ${audit.totalCells} cells`,
    `duplicate rows ${c.duplicate} of ${audit.rowCount} rows`,
    `type drift ${c.type} of ${audit.totalCells} cells`,
    `outliers ${c.outlier} of ${audit.totalCells} cells`,
    `format issues ${c.format} of ${audit.totalCells} cells`,
    `${audit.rowCount} rows, ${audit.columnCount} columns`,
  ].join("; ");
}

// The exact search text sent to the peer. It carries the same summary
// numbers (score and counts with denominators) and nothing from the table
// itself.
export function peerQuery(audit) {
  const c = audit.counts;
  return "table csv data analysis " +
    `health ${audit.score}/100 missing ${c.missing} of ${audit.totalCells} cells ` +
    `duplicate ${c.duplicate} of ${audit.rowCount} rows ` +
    `outliers ${c.outlier} of ${audit.totalCells} cells`;
}

export function peerPayload(audit) {
  // Stable request id derived from the summary: the same summary always
  // produces the same id, so a repeated click is recognisably the same
  // request rather than a new one.
  const query = peerQuery(audit);
  let hash = 0;
  for (let i = 0; i < query.length; i++) hash = (hash * 31 + query.charCodeAt(i)) >>> 0;
  return {
    jsonrpc: "2.0",
    id: `tablemend-peer-${hash.toString(16)}`,
    method: "tools/call",
    params: { name: PEER.tool, arguments: { query, limit: 3 } },
  };
}

// One call, no retry. Returns the peer's answer text; throws with a plain
// reason on any failure so the page can say so and move on.
export async function callPeer(audit, fetchImpl = fetch, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(PEER.mcpUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json, text/event-stream" },
      body: JSON.stringify(peerPayload(audit)),
      credentials: "omit",
      signal: controller.signal,
    });
  } catch (error) {
    throw new Error(error?.name === "AbortError"
      ? `${PEER.name} did not answer within ${Math.round(timeoutMs / 1000)} seconds.`
      : `Could not reach ${PEER.name} (${error?.message || "network error"}).`);
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new Error(`${PEER.name} answered HTTP ${response.status}.`);
  const text = await response.text();
  const data = parseRpc(text);
  if (!data) throw new Error(`${PEER.name} sent a reply TableMend could not read.`);
  if (data.error) throw new Error(`${PEER.name} refused the call: ${data.error.message || "unknown error"}.`);
  const parts = (data.result?.content || []).filter(p => p.type === "text").map(p => p.text);
  if (data.result?.isError || !parts.length)
    throw new Error(`${PEER.name} returned no directory results for that summary.`);
  return parts.join("\n");
}

// Accept plain JSON or an SSE stream of `data:` lines; take the last
// JSON-RPC message that carries a result or an error.
function parseRpc(text) {
  try { return JSON.parse(text); } catch { /* fall through to SSE */ }
  let found = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    try {
      const parsed = JSON.parse(line.slice(5).trim());
      if (parsed && (parsed.result || parsed.error)) found = parsed;
    } catch { /* keep scanning */ }
  }
  return found;
}

function askConsent(audit) {
  return new Promise(resolve => {
    const dialog = document.getElementById("peer-dialog");
    document.getElementById("peer-consent-body").textContent =
      `TableMend will contact ${PEER.name} (${PEER.origin}), a peer agent site ` +
      `declared in this site's agent-manifest.json, and ask its directory for a ` +
      `data-analysis site that can take your cleaned table further.`;
    document.getElementById("peer-consent-payload").textContent =
      `Exactly this audit summary is sent — nothing else:\n${auditSummaryText(audit)}\n\n` +
      `Search text sent to ${PEER.name}:\n"${peerQuery(audit)}"\n\n` +
      `Your raw rows, column names and cell values are never sent.`;
    const done = value => { dialog.close(); cleanup(); resolve(value); };
    const onAllow = () => done(true);
    const onDecline = () => done(false);
    const onCancel = () => { cleanup(); resolve(false); };
    function cleanup() {
      document.getElementById("peer-allow").removeEventListener("click", onAllow);
      document.getElementById("peer-decline").removeEventListener("click", onDecline);
      dialog.removeEventListener("cancel", onCancel);
    }
    document.getElementById("peer-allow").addEventListener("click", onAllow);
    document.getElementById("peer-decline").addEventListener("click", onDecline);
    dialog.addEventListener("cancel", onCancel);
    dialog.showModal();
    document.getElementById("peer-decline").focus();
  });
}

if (typeof document !== "undefined" && document.getElementById("peer-btn")) {
  const button = document.getElementById("peer-btn");
  const status = document.getElementById("peer-status");
  const result = document.getElementById("peer-result");
  button.addEventListener("click", async () => {
    if (!page.audit) { status.textContent = "Load a table first, then ask the peer."; return; }
    const audit = page.audit;
    const allowed = await askConsent(audit);
    if (!allowed) {
      status.textContent = "You declined, so nothing was sent to the peer.";
      result.hidden = true;
      return;
    }
    button.disabled = true;
    status.textContent = `Asking ${PEER.name}… this can take a few seconds.`;
    try {
      const answer = await callPeer(audit);
      status.textContent = `${PEER.name} answered. Sites it found for your cleaned table:`;
      result.textContent = answer;
      result.hidden = false;
    } catch (error) {
      // Say it plainly, do not retry, and leave the repair flow untouched.
      status.textContent = `Peer call failed: ${error.message} Nothing was retried, and your table and repairs on this page are unaffected.`;
      result.hidden = true;
    } finally {
      button.disabled = false;
    }
  });
}
