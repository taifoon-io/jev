// Read, and check, the grade of a paid sale: did the seller deliver what the buyer paid for?
//   node examples/grade-sale.mjs rs_mxavzi5u_2c9be03f18
//
// Every sale the coordination layer resells carries one grade on its record (GET /v1/resale/sales/{id} → `grade`).
// The grade is made in two steps: code checks the delivered answer first (a failed check is a reject, and Jev is not
// asked); then Jev answers on TypeSafe System One and code composes the verdict. The decision is recorded at
// /v1/judge/decisions/{id} and its digest is written on chain by the recorder: that transaction is the grade's signature.
// A sale is paid out only on a passing, signed grade. A sale with no grade says why (`ungraded.reason`).
//
// This script reads the grade from the record, fetches the decision it names, and recomputes the decision's digest
// offline with this package's own code. The operator of a sale grades it with its own key; set TAIFOON_RELAYER_KEY
// to ask the layer to grade the sale first (it is sent to the layer only, and never printed or stored).
import { verifyDecision } from '@taifoon/jev';

const LAYER = process.env.TAIFOON_LAYER ?? 'https://coord.taifoon.dev';
const sale = process.argv[2];
if (!/^rs_[a-z0-9]+_[0-9a-f]{10}$/.test(sale ?? '')) { console.error('usage: node examples/grade-sale.mjs <sale id, rs_…>'); process.exit(64); }
const get = async (path) => { const r = await fetch(`${LAYER}/v1${path}`); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); };

let rec = await get(`/resale/sales/${sale}`);
if (process.env.TAIFOON_RELAYER_KEY && rec.sale?.handshake_id) {
  // the sale lane of the one grader: code checks, then System One, the verdict written onto the sale
  const r = await fetch(`${LAYER}/v1/judge/compose`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': process.env.TAIFOON_RELAYER_KEY },
    body: JSON.stringify({ handshake_id: rec.sale.handshake_id, sale, house: 'sale', record: 'devnet' }) });
  const j = await r.json(); if (!r.ok) throw new Error(`compose: HTTP ${r.status} ${j.code ?? j.error ?? ''}`);
  rec = await get(`/resale/sales/${sale}`);
}

const g = rec.grade;
if (!g) { console.log('no grade:', rec.ungraded?.reason ?? 'unknown'); process.exit(2); }
console.log(`${g.verdict} · by ${g.grader.by}${g.grader.model ? ` (${g.grader.model}, ${g.grader.connection ?? 'code'})` : ''} · recorded ${g.recorded_at}`);
for (const c of g.checks) console.log(' ', c.ok ? 'ok  ' : 'FAIL', c.id);

const d = await get(g.decision);
const check = verifyDecision(d.decision ?? d);
console.log('decision', g.decision_id, check.ok ? 'recomputes' : check.problems.join(' · '));
for (const a of (d.decision ?? d).answers ?? []) console.log(' ', a.id.padEnd(18), a.value, a.probabilities);
if (!g.signature) { console.log('signature: not on chain yet'); process.exit(3); }
const same = check.digest.toLowerCase() === g.signature.digest.toLowerCase();
console.log(`signature: digest ${same ? 'matches' : 'DIFFERS FROM'} the decision · chain ${g.signature.anchor.chain} · tx ${g.signature.anchor.tx}`);
process.exit(check.ok && same ? 0 : 1);
