// Townhouse worked example (Phase 4c): 4 strata terraces. INVENTED DATA.
//
// An independent calculation written straight from docs/calc-spec.md
// (§2–§8, §9 staged sales, §10 townhouses). It does NOT use the engine, so it
// can check it. It is a CANDIDATE benchmark until the owner has checked it by
// hand or in a spreadsheet.
//
// Run:  node docs/worked-examples/townhouses-4.mjs
// Writes townhouses-4-cashflow.csv next to this file and prints every step.

import { writeFileSync } from "node:fs";

// --- Inputs ---------------------------------------------------------------
const X = {
  // site
  siteArea: 1000, frontage: 20, maxFSR: 0.6,
  // product: 4 dwellings, Terraces facing street, Strata, Premium, 4 bed, 3 bath
  dwellings: 4, rateForQuality: 4100, layoutAdj: 1.0, beds: 4, baths: 3,
  // acquisition
  purchase: 1500000, purchLegal: 3500, dd: 8000,
  // fixed soft costs (architect, services, contributions, subdivision come from the product rules)
  engineers: 35000, surveyor: 8000, reports: 25000, approval: 35000,
  // build
  demo: 45000, extras: 0, prelims: 6, hbcf: 1.2, lsl: 0.25, cont: 7.5,
  // holding $/yr (land tax depends on the owning entity: company vs trust)
  rates: 5000, landTax: 18000, insur: 8000,
  // programme (months)
  mApprove: 4, mBuild: 12, mSell: 3,
  // finance
  lvr: 70, rate: 8.5, estab: 1, target: 20,
  // sales
  price: 1750000, agentPct: 2, marketing: 40000, saleLegal: 3500, sold: 4,
};

// --- Product rules (calc-spec §10, approved 4c defaults) --------------------
const GFA_BY_BEDS = { 3: 125, 4: 150, 5: 180 };
const scaled = (base, each, n) => base + each * n;

// --- NSW duty, 1 July 2026 (calc-spec §2) -----------------------------------
const BRACKETS = [[0, 0, 0.0125], [18000, 225, 0.015], [38000, 525, 0.0175], [103000, 1662, 0.035], [387000, 11602, 0.045], [1290000, 52237, 0.055], [3870000, 194137, 0.07]];
function duty(v) {
  let b = BRACKETS[0];
  for (const x of BRACKETS) if (v > x[0]) b = x;
  return Math.max(20, b[1] + (v - b[0]) * b[2]);
}

function irr(cf) {
  const npv = (x) => cf.reduce((a, c, i) => a + c / Math.pow(1 + x, i), 0);
  let lo = -0.99, hi = 1;
  if (npv(lo) * npv(hi) > 0) return NaN;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return Math.pow(1 + (lo + hi) / 2, 12) - 1;
}

// Bisection for a decreasing function (calc-spec §8, 60 halvings).
function bisect(fn, lo, hi) {
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (fn(m) > 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

function run(s, { staged, purchase = s.purchase, price = s.price }) {
  const n = s.dwellings;
  // product
  const buildRate = Math.round((s.rateForQuality * s.layoutAdj) / 50) * 50;
  const gfaEach = Math.min(GFA_BY_BEDS[s.beds] + (s.baths - 2) * 6, Math.floor((s.siteArea * s.maxFSR) / n));
  const subdiv = scaled(15000, 2500, n); // strata title creation
  const external = scaled(45000, 8000, n); // common driveway and landscaping
  const contrib = 20000 * (n - 1); // per additional dwelling
  const architect = scaled(40000, 10000, n);
  const services = scaled(8000, 10000, n);
  // costs (§4)
  const d = duty(purchase);
  const gfa = n * gfaEach;
  const land = purchase + d + s.purchLegal + s.dd;
  const soft = architect + s.engineers + s.surveyor + s.reports + s.approval + contrib + services + subdiv;
  const base = gfa * buildRate + external + s.extras;
  const buildNet = base * (1 + s.prelims / 100) + s.demo;
  const hbcf = (buildNet * s.hbcf) / 100;
  const lsl = buildNet >= 250000 ? (buildNet * s.lsl) / 100 : 0;
  const cont = (buildNet * s.cont) / 100;
  const hard = buildNet + hbcf + lsl + cont;
  const T = s.mApprove + s.mBuild + s.mSell;
  const holdingPerYear = s.rates + s.landTax + s.insur;
  const holding = (holdingPerYear * T) / 12;
  const pre = land + soft + hard + holding;
  // finance (§5): equity first — land, then soft + holding, then hard
  const debt = (pre * s.lvr) / 100;
  const equity = pre - debt;
  const r = s.rate / 100 / 12;
  let e = equity;
  const take = (x) => { const u = Math.min(e, x); e -= u; return x - u; };
  const dL = take(land), dS = take(soft + holding), dH = take(hard);
  const interestAvg = dL * r * T + dS * r * (s.mApprove / 2 + s.mBuild + s.mSell) + dH * r * (s.mBuild / 2 + s.mSell);
  const fees = (debt * s.estab) / 100;
  // revenue (§6)
  const sold = s.sold;
  const grv = price * n;
  const soldGRV = price * sold;
  const salesCost = (soldGRV * s.agentPct) / 100 + s.marketing + s.saleLegal * sold;
  const gst = Math.max(0, soldGRV - (purchase * sold) / n) / 11;
  const retained = (n - sold) * price;
  const saleNet = soldGRV - salesCost - gst;
  const netRevenue = saleNet + retained;
  // settlements (§9): whole dwellings, even over the selling months, remainder last
  const settle = Array(T + 1).fill(0);
  if (!staged || s.mSell === 0) settle[T] = sold;
  else {
    const each = Math.floor(sold / s.mSell), rem = sold % s.mSell, first = T - s.mSell + 1;
    for (let i = 0; i < s.mSell; i++) settle[first + i] = each + (i >= s.mSell - rem ? 1 : 0);
  }
  const proceeds = settle.map((k) => (saleNet * k) / sold);
  // principal repaid first; repaid in month m saves r × (T − m) months of interest
  let principalLeft = debt, interestSaved = 0;
  const principalRepaid = proceeds.map((p, m) => {
    const x = Math.max(0, Math.min(principalLeft, p));
    principalLeft -= x;
    interestSaved += x * r * (T - m);
    return x;
  });
  const interest = interestAvg - interestSaved;
  const finance = interest + fees;
  const tdc = pre + finance;
  const profit = netRevenue - tdc;
  // cash flows (§7): land at 0, holding monthly, soft over approval, hard over build
  const out = Array(T + 1).fill(0);
  out[0] += land;
  for (let m = 1; m <= T; m++) {
    out[m] += holdingPerYear / 12;
    if (m <= s.mApprove) out[m] += soft / Math.max(1, s.mApprove);
    else if (m <= s.mApprove + s.mBuild) out[m] += hard / Math.max(1, s.mBuild);
  }
  const pcf = out.map((o, m) => -o + proceeds[m] + (m === T ? retained : 0));
  // equity: pays costs until used up; proceeds repay the lender (debt + interest + fees) first
  let left = equity, owed = debt + finance;
  const ecf = out.map((o, m) => {
    const u = Math.min(left, o);
    left -= u;
    const toLender = Math.max(0, Math.min(owed, proceeds[m]));
    owed -= toLender;
    let v = -u + proceeds[m] - toLender;
    if (m === T) v += retained - owed;
    return v;
  });
  return {
    buildRate, gfaEach, gfa, subdiv, external, contrib, architect, services,
    duty: d, land, soft, base, buildNet, hbcf, lsl, cont, hard, T, holding, pre,
    debt, equity, debtLand: dL, debtSoftHolding: dS, debtHard: dH, interestAvg, interestSaved, interest, fees, finance, tdc,
    grv, salesCost, gst, retained, saleNet, netRevenue, profit,
    marginOnCost: profit / tdc, marginOnRevenue: profit / grv, returnOnEquity: profit / equity,
    projectIRR: irr(pcf), equityIRR: irr(ecf),
    settle, proceeds, principalRepaid, out, pcf, ecf,
  };
}

const results = {};
for (const staged of [false, true]) {
  const R = run(X, { staged });
  const tg = X.target / 100;
  R.residualLandValue = bisect((p) => { const x = run(X, { staged, purchase: p }); return x.profit - tg * x.tdc; }, 0, Math.max(1, 1.5 * R.grv));
  R.landHeadroom = R.residualLandValue - X.purchase;
  R.breakEvenPrice = bisect((p) => -run(X, { staged, price: p }).profit, 0, Math.max(1, 3 * X.price));
  results[staged ? "staged" : "atEnd"] = R;
  console.log(`\n=== Sales ${staged ? "staged over the selling months" : "all at the end (default)"} ===`);
  for (const [k, v] of Object.entries(R)) {
    if (Array.isArray(v)) continue;
    console.log(k.padEnd(18), Math.abs(v) < 5 && !Number.isInteger(v) ? v.toFixed(6) : v.toFixed(2));
  }
}

const a = results.atEnd, b = results.staged;
const rows = ["month,costs_out,AT_END_project_cf,AT_END_equity_cf,STAGED_dwellings_settled,STAGED_net_proceeds,STAGED_principal_repaid,STAGED_project_cf,STAGED_equity_cf"];
a.out.forEach((o, m) =>
  rows.push([m, o.toFixed(2), a.pcf[m].toFixed(2), a.ecf[m].toFixed(2), b.settle[m], b.proceeds[m].toFixed(2), b.principalRepaid[m].toFixed(2), b.pcf[m].toFixed(2), b.ecf[m].toFixed(2)].join(",")),
);
writeFileSync(new URL("./townhouses-4-cashflow.csv", import.meta.url), rows.join("\n") + "\n");
console.log("\nWrote townhouses-4-cashflow.csv");
