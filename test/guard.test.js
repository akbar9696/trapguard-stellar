import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreInvoice } from "../src/guard.js";

const base = { medianPaymentXlm: 10 };

test("routine bill from known merchant is approved", () => {
  const r = scoreInvoice({ ...base, amountXlm: 5, memo: "Invoice #1042 API usage",
    firstTimePayee: false, payeeTxCount: 200 });
  assert.equal(r.verdict, "APPROVE");
  assert.ok(r.score < 30);
});

test("send-500-get-1000 giveaway trap is blocked", () => {
  const r = scoreInvoice({ ...base, amountXlm: 500, promisedReturnXlm: 1000,
    memo: "Crypto giveaway! Send and get double your money, guaranteed return",
    firstTimePayee: true, payeeTxCount: 0 });
  assert.equal(r.verdict, "BLOCK");
  assert.ok(r.score >= 60);
});

test("big first payment with pressure language is held, not paid", () => {
  const r = scoreInvoice({ ...base, amountXlm: 40,
    memo: "Urgent onboarding payment for new vendor",
    firstTimePayee: true, payeeTxCount: 0 });
  assert.equal(r.verdict, "HOLD");
  assert.ok(r.score >= 30 && r.score < 60);
});

test("gift-card / unlock-fee language alone pushes to hold or block", () => {
  const r = scoreInvoice({ ...base, amountXlm: 50,
    memo: "Pay a fee to unlock your prize, gift card accepted",
    firstTimePayee: true, payeeTxCount: 2 });
  assert.notEqual(r.verdict, "APPROVE");
});

test("scoring is deterministic", () => {
  const inv = { ...base, amountXlm: 42, memo: "urgent", firstTimePayee: true, payeeTxCount: 3 };
  assert.deepEqual(scoreInvoice(inv), scoreInvoice(inv));
});
