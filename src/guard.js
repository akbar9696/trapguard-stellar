// TrapGuard scoring engine.
// Pure and deterministic: same invoice in, same verdict out. No network here,
// so every rule is unit-testable. The on-chain part lives in demo.js.

const TRAP_PHRASES = [
  "double your", "guaranteed return", "guaranteed profit", "send and get",
  "gift card", "unlock fee", "pay a fee to", "secret investment",
  "crypto giveaway", "risk-free", "risk free", "act now", "urgent",
  "limited slots", "wire transfer only", "do not tell", "keep this secret",
];

/**
 * Score an invoice an AI agent is about to pay.
 * @param {object} inv
 * @param {number} inv.amountXlm        amount requested, in XLM
 * @param {string} inv.memo             invoice memo / description text
 * @param {boolean} inv.firstTimePayee  payer has never paid this account
 * @param {number} inv.payeeTxCount     on-chain tx count of the payee (history depth)
 * @param {number} [inv.promisedReturnXlm] amount the payee promises to send back
 * @param {number} [inv.medianPaymentXlm]  payer's typical payment size
 * @returns {{score:number, verdict:string, reasons:string[]}}
 *   verdict: APPROVE (<30) | HOLD (30-59, cooling-off escrow) | BLOCK (>=60)
 */
export function scoreInvoice(inv) {
  const reasons = [];
  let score = 0;
  const memo = (inv.memo || "").toLowerCase();
  const median = inv.medianPaymentXlm || 10;

  // 1. Promised-return trap: "send 500, get 1,000 back" is the oldest scam
  //    on every chain. Any promised multiple >= 1.5x is near-fatal alone.
  if (inv.promisedReturnXlm && inv.amountXlm > 0) {
    const multiple = inv.promisedReturnXlm / inv.amountXlm;
    if (multiple >= 1.5) {
      score += 45;
      reasons.push(`promised return ${multiple.toFixed(1)}x the payment (+45)`);
    } else if (multiple > 1.05) {
      score += 20;
      reasons.push(`promised return ${multiple.toFixed(2)}x the payment (+20)`);
    }
  }

  // 2. Trap language in the memo.
  let phraseHits = 0;
  for (const phrase of TRAP_PHRASES) {
    if (memo.includes(phrase)) phraseHits++;
  }
  if (phraseHits > 0) {
    const pts = Math.min(45, phraseHits * 15);
    score += pts;
    reasons.push(`${phraseHits} trap phrase(s) in memo (+${pts})`);
  }

  // 3. First-time payee: agents get phished by look-alike / brand-new accounts.
  if (inv.firstTimePayee) {
    score += 20;
    reasons.push("first-time payee (+20)");
  }

  // 4. Payee history depth on-chain. A fresh account with almost no
  //    transactions asking for money is a classic throwaway scam wallet.
  if (inv.payeeTxCount < 5) {
    score += 15;
    reasons.push(`payee has only ${inv.payeeTxCount} on-chain tx (+15)`);
  } else if (inv.payeeTxCount < 50) {
    score += 5;
    reasons.push(`payee history is thin (${inv.payeeTxCount} tx) (+5)`);
  }

  // 5. Amount anomaly vs the payer's normal payment size.
  const ratio = inv.amountXlm / median;
  if (ratio >= 20) {
    score += 25;
    reasons.push(`amount is ${ratio.toFixed(0)}x the payer's median payment (+25)`);
  } else if (ratio >= 5) {
    score += 12;
    reasons.push(`amount is ${ratio.toFixed(1)}x the payer's median payment (+12)`);
  }

  score = Math.min(100, score);
  const verdict = score >= 60 ? "BLOCK" : score >= 30 ? "HOLD" : "APPROVE";
  if (reasons.length === 0) reasons.push("no trap signals");
  return { score, verdict, reasons };
}
