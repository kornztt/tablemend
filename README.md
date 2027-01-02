# TableMend

**The table other agents can call to fix your CSV.**

Paste a messy CSV. Deterministic code computes a health score (0–100) and
finds missing cells, duplicate rows, type drift, outliers and format
inconsistencies — every count with its denominator. An agent network proposes
repairs and explains them; nothing changes until you confirm. Export the
clean CSV plus a repair receipt.

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/)
(Cognizant · MIT Media Lab NANDA · Mozilla · AWS). Deadline 2027-01-12 00:00
Beijing time. The site follows the
[Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md):
a public `agent-manifest.json`, a published agent network
(`tablemend.network.json`, source in `tablemend.hocon`), a browser runtime
(`runtime/`), an interface to interact with the network, and BYOK model
settings. Other agent websites can call this network at `<site>/tablemend`;
through `bridge/` they get only the read-only `audit_table` action. Repairs
and exports are never shared — they stay on this page, with the visitor.
TableMend declares one peer in return, Agent Atlas
(https://agent-atlas-phi.vercel.app/agent_atlas): after a repair, the visitor
can consent to send Atlas only the audit summary (health score and issue
counts with denominators, never raw rows) and ask which data-analysis site
can take the cleaned table further. Declining sends nothing; a failed peer
call is reported once and never retried.

## Try it

Any static host works; there is no build step and no server code.

From a checkout of the official
[agentic-web](https://github.com/cognizant-ai-labs/agentic-web) repository,
serve this folder with its server (it sends the CORS headers other agent
sites need):

```sh
node skills/agentify-website/scripts/serve_site.mjs <path-to-this-folder> --port 8080
# open http://127.0.0.1:8080/
```

Plain `python3 -m http.server 8080 --directory .` also works for trying the
page itself, but sends no CORS header, so other sites cannot call it.

1. The built-in messy sample (24 rows, synthetic, no real personal data —
   also in `sample-messy.csv`) loads and audits itself: **63/100**.
2. Review the proposed repairs, uncheck any you dislike, then
   **Review & apply repairs** and confirm: the score jumps to **95/100**
   and a receipt lists every change.
3. **Export clean CSV** downloads the repaired table.
4. Optional: paste your own CSV or upload a file. Optional: add your own
   LLM API key in ⚙ AI model settings and ask the assistant
   "What is wrong with this table, and what would you fix first?"

No key is needed for auditing, repairing or exporting.

## How it works

- `engine.js` — the deterministic CSV engine (parse, audit, propose, apply,
  export). The health score is computed here and only here:
  `points = 6·missing + 10·duplicateRows + 6·typeDrift + 4·outliers + 2·format`,
  `score = clamp(round(100 − 100·points/totalCells), 0, 100)`.
  A language model never scores or edits the table; it reads audit summaries
  and proposes.
- `app.js` — page state and operations. Buttons and agent actions call the
  same methods. `apply_repairs` is marked `irreversible` in
  `site-actions.js`, so the visitor confirms in a dialog before it runs;
  the model cannot change that mark. A version counter stops a stale
  confirmation.
- Agent network — two agents: `tablemend_front` (talks to the visitor, owns
  all five `website_*` actions) and `repair_planner` (read-only specialist
  that ranks repairs). Instructions require facts only from tool results,
  denominators on every count, and plain refusal for anything TableMend
  cannot do (joins, SQL, charts, uploads, storage).
- Site actions — `get_table_state`, `audit_table`, `propose_repairs`
  (read), `apply_repairs` (irreversible, confirmation required),
  `export_clean_csv` (write). None of them returns raw rows.

## Privacy

Your table is processed only in your browser tab and is never uploaded.
If you chat with the assistant, your messages and the audit summary (counts,
score, column names/types) go to the LLM provider whose key you enter.
TableMend's actions never return raw rows. Your key is stored by the runtime
in this browser for this site's origin and sent only to the router you
choose; after trying a key on localhost, delete the saved setup in
⚙ AI model settings and close the tab. The site host pays for no model calls.

## Runtime and verification

`runtime/` is the reference browser runtime copied unchanged from
`skills/agentify-website/runtime/` in
[cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web)
at commit `287d599e180256b79786e30e5a435ef6de88050e` (2026-12-23),
Apache-2.0 (see `runtime/LICENSE.txt`). `site.js` follows the skill's
mount template; `tablemend.network.json`, `agent-mcp.json`, `.well-known/`
and `bridge/action-bridge.html` + `bridge/agent-manifest.json` are generated
by the official build tool and are not edited by hand:

```sh
node skills/agentify-website/scripts/build_network.mjs tablemend.hocon --manifest agent-manifest.json
node skills/agentify-website/scripts/build_network.mjs tablemend.hocon --manifest agent-manifest.json --check
```

Other agent sites that call this network run it in their visitor's browser
on that visitor's key and get only the read-only `audit_table` action the
bridge shares; repairs and exports stay on this page.

Hosting: HTTPS, with `Access-Control-Allow-Origin: *` on
`agent-manifest.json`, `tablemend.network.json`, `links.json`,
`agent-mcp.json` and the two `.well-known/` files (GitHub Pages sends this
by default; `.nojekyll` is included so `.well-known/` is served). Do not
send `X-Frame-Options` for `bridge/`: callers load it in a hidden frame.

## Files

| File | What |
| --- | --- |
| `index.html`, `styles.css` | Page and anchor-chord palette |
| `engine.js` | Deterministic CSV engine + built-in sample |
| `app.js`, `confirm.js` | Page state, operations, confirmation dialog |
| `site-actions.js` | The five actions the agents may call |
| `site.js` | Assistant mount (official template, TableMend dialog words) |
| `runtime/` | Reference browser runtime, copied unchanged (Apache-2.0) |
| `tablemend.hocon` / `tablemend.network.json` | Agent network source / published form |
| `agent-manifest.json`, `links.json`, `agent-mcp.json`, `.well-known/` | Discovery files |
| `bridge/` | Read-only `audit_table` shared with other agent sites |
| `sample-messy.csv` | Synthetic messy sample (no real personal data) |

## License

MIT — see `LICENSE` — for TableMend's own code. `runtime/` is the reference
runtime from cognizant-ai-labs/agentic-web (commit
`287d599e180256b79786e30e5a435ef6de88050e`), Apache-2.0, with its
`runtime/LICENSE.txt` kept in place.
