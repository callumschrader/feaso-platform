// Checklist risk allowances, worked example: the Earlwood benchmark with two
// allowances. An independent calculation from docs/calc-spec.md (§2–§8, §13).
// It does NOT use the engine, so it can check it. A CANDIDATE benchmark until
// the owner has checked it.
//
//   Acid sulfate soils   $40,000 and 2 months, Construction
//   Flood planning area  $15,000 and 1 month,  Approval
//
// Run:  node docs/worked-examples/risk-allowances.mjs

const DUTY = [[0, 0, 0.0125], [18000, 225, 0.015], [38000, 525, 0.0175], [103000, 1662, 0.035], [387000, 11602, 0.045], [1290000, 52237, 0.055], [3870000, 194137, 0.07]];
const duty = (v) => {
  const [from, base, rate] = DUTY.findLast((b) => v > b[0]) ?? DUTY[0];
  return Math.max(20, base + (v - from) * rate);
};

function run(purchase, risk) {
  // Programme: each allowance lengthens its own phase.
  const approve = 3 + risk.approvalMonths, build = 10 + risk.constructionMonths, sell = 2;
  const T = approve + build + sell;

  // Costs. The allowances carry no preliminaries, warranty, levy or contingency.
  const land = purchase + duty(purchase) + 3500 + 6000;
  const soft = 60000 + 25000 + 6000 + 15000 + 25000 + 20000 + 30000 + 30000;
  const buildNet = (2 * 154 * 3500 + 80000) * 1.06 + 45000;
  const hard = buildNet * (1 + 0.012 + 0.0025 + 0.075);
  const holding = ((4500 + 12000 + 6000) * T) / 12;
  const riskCost = risk.approvalCost + risk.constructionCost;
  const pre = land + soft + hard + holding + riskCost;

  // Finance (average method): equity pays land first, then soft + holding, then hard.
  // Each allowance is paid with its phase.
  const r = 0.085 / 12;
  const debt = 0.7 * pre;
  const softAll = soft + holding + risk.approvalCost;
  const hardAll = hard + risk.constructionCost;
  let equity = pre - debt;
  const borrow = (x) => { const own = Math.min(equity, x); equity -= own; return x - own; };
  const [dLand, dSoft, dHard] = [borrow(land), borrow(softAll), borrow(hardAll)];
  const interest = dLand * r * T + dSoft * r * (approve / 2 + build + sell) + dHard * r * (build / 2 + sell);
  const finance = interest + 0.01 * debt;
  const tdc = pre + finance;

  // Sales: 2 × $2.65m, margin scheme GST.
  const grv = 2 * 2650000;
  const selling = grv * 0.02 + 25000 + 2 * 3500;
  const gst = Math.max(0, grv - purchase) / 11;
  const profit = grv - selling - gst - tdc;
  return { T, holding, riskCost, pre, debt, finance, tdc, profit, marginOnCost: profit / tdc };
}

function maxOffer(risk) {
  let lo = 0, hi = 1.5 * 5300000;
  for (let i = 0; i < 60; i++) {
    const p = (lo + hi) / 2, x = run(p, risk);
    if (x.profit - 0.2 * x.tdc > 0) lo = p; else hi = p;
  }
  return (lo + hi) / 2;
}

const NONE = { approvalCost: 0, constructionCost: 0, approvalMonths: 0, constructionMonths: 0 };
const RISK = { approvalCost: 15000, constructionCost: 40000, approvalMonths: 1, constructionMonths: 2 };
for (const [name, risk] of [["Without allowances", NONE], ["With allowances", RISK]]) {
  console.log(name);
  for (const [k, v] of Object.entries({ ...run(2100000, risk), maxOffer: maxOffer(risk) })) console.log(`  ${k.padEnd(13)} ${k === "marginOnCost" ? v.toFixed(6) : v.toFixed(2)}`);
}
