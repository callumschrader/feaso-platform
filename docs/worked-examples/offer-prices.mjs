// Max offer and walk-away price, worked example: the Earlwood benchmark at a
// 20% and a 15% margin on cost. An independent calculation from
// docs/calc-spec.md (§2–§8). It does NOT use the engine, so it can check it.
// Signed off by the owner 24 Dec 2026.
//
// Run:  node docs/worked-examples/offer-prices.mjs

const DUTY = [[0, 0, 0.0125], [18000, 225, 0.015], [38000, 525, 0.0175], [103000, 1662, 0.035], [387000, 11602, 0.045], [1290000, 52237, 0.055], [3870000, 194137, 0.07]];
const duty = (v) => {
  const [from, base, rate] = DUTY.findLast((b) => v > b[0]) ?? DUTY[0];
  return Math.max(20, base + (v - from) * rate);
};

function run(purchase) {
  const approve = 3, build = 10, sell = 2, T = 15;
  const land = purchase + duty(purchase) + 3500 + 6000;
  const soft = 60000 + 25000 + 6000 + 15000 + 25000 + 20000 + 30000 + 30000;
  const hard = ((2 * 154 * 3500 + 80000) * 1.06 + 45000) * (1 + 0.012 + 0.0025 + 0.075);
  const holding = ((4500 + 12000 + 6000) * T) / 12;
  const pre = land + soft + hard + holding;

  const r = 0.085 / 12;
  const debt = 0.7 * pre;
  let own = pre - debt;
  const borrow = (x) => { const e = Math.min(own, x); own -= e; return x - e; };
  const [dLand, dSoft, dHard] = [borrow(land), borrow(soft + holding), borrow(hard)];
  const interest = dLand * r * T + dSoft * r * (approve / 2 + build + sell) + dHard * r * (build / 2 + sell);
  const cost = pre + interest + 0.01 * debt;

  const grv = 2 * 2650000;
  const profit = grv - (grv * 0.02 + 25000 + 2 * 3500) - Math.max(0, grv - purchase) / 11 - cost;
  return { price: purchase, margin: profit / cost, profit, equity: pre - debt, cost };
}

/** The price where the margin is exactly `m`: margin falls as the price rises. */
function priceAt(m) {
  let lo = 0, hi = 7950000;
  while (hi - lo > 1e-6) {
    const mid = (lo + hi) / 2;
    if (run(mid).margin > m) lo = mid; else hi = mid;
  }
  return run(lo);
}

for (const [name, x] of [["Price entered", run(2100000)], ["Max offer, 20%", priceAt(0.2)], ["Walk-away, 15%", priceAt(0.15)]]) {
  console.log(name);
  for (const [k, v] of Object.entries(x)) console.log(`  ${k.padEnd(8)} ${k === "margin" ? v.toFixed(6) : v.toFixed(2)}`);
}
