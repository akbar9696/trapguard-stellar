// TrapGuard Stellar — live testnet demo.
//
// An AI agent holds a Stellar wallet and pays invoices (the x402 / agent
// payments world). TrapGuard sits between the agent and the network:
//
//   APPROVE -> pay directly (normal Stellar payment)
//   HOLD    -> cooling-off escrow: a claimable balance the payee can only
//              claim after a delay, and the payer can reclaim later.
//              A human (or a second agent) gets time to veto a trap.
//   BLOCK   -> no funds move; the verdict is anchored on-chain with
//              manageData so the decision itself is auditable.
//
// Everything runs on Stellar TESTNET with Friendbot funds. Fee: $0.
// Secrets are generated in memory only and never written to disk.

import {
  Keypair, Horizon, TransactionBuilder, Networks, Operation, Asset,
  Claimant, Memo, BASE_FEE,
} from "@stellar/stellar-sdk";
import { writeFileSync } from "node:fs";
import { scoreInvoice } from "./guard.js";

const server = new Horizon.Server("https://horizon-testnet.stellar.org");
const NETWORK = Networks.TESTNET;
const EXPLORER = "https://stellar.expert/explorer/testnet/tx/";

async function fund(publicKey) {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${publicKey}`);
  if (!res.ok) throw new Error(`friendbot failed for ${publicKey}: ${res.status}`);
}

async function payeeTxCount(publicKey) {
  try {
    const page = await server.transactions().forAccount(publicKey).limit(50).call();
    return page.records.length;
  } catch {
    return 0; // unfunded / brand-new account: zero history
  }
}

async function submit(source, ops, memoText) {
  const account = await server.loadAccount(source.publicKey());
  const builder = new TransactionBuilder(account, {
    fee: BASE_FEE, networkPassphrase: NETWORK,
  });
  for (const op of ops) builder.addOperation(op);
  const tx = builder.addMemo(Memo.text(memoText.slice(0, 28))).setTimeout(300).build();
  tx.sign(source);
  const xdr = tx.toEnvelope().toXDR("base64");
  // Submit through the Soroban RPC endpoint (Horizon's submit endpoint is
  // slow under load); then poll getTransaction until SUCCESS.
  const rpc = async (method, params) => {
    const res = await fetch("https://soroban-testnet.stellar.org", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(30000),
    });
    const body = await res.json();
    if (body.error) throw new Error(JSON.stringify(body.error));
    return body.result;
  };
  let sent;
  for (let attempt = 1; ; attempt++) {
    try { sent = await rpc("sendTransaction", { transaction: xdr }); break; }
    catch (err) { if (attempt >= 4) throw err; await new Promise((r) => setTimeout(r, 3000)); }
  }
  if (sent.status === "ERROR") throw new Error(`sendTransaction: ${JSON.stringify(sent)}`);
  const hash = sent.hash;
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const got = await rpc("getTransaction", { hash });
      if (got.status === "SUCCESS") return hash;
      if (got.status === "FAILED") throw new Error(`tx failed on-chain: ${hash}`);
    } catch (err) {
      if (String(err.message).includes("failed on-chain")) throw err;
      // transient RPC error: keep polling
    }
  }
  throw new Error(`tx not confirmed after 60s: ${hash}`);
}

// The cooling-off escrow: payee may claim after `holdSeconds`, payer may
// reclaim after `reclaimSeconds`. Both predicates are enforced by the
// Stellar protocol itself, not by our server.
function holdEscrowOp(payer, payee, amountXlm, holdSeconds, reclaimSeconds) {
  const after = (s) => Claimant.predicateNot(Claimant.predicateBeforeRelativeTime(String(s)));
  return Operation.createClaimableBalance({
    asset: Asset.native(),
    amount: String(amountXlm),
    claimants: [
      new Claimant(payee, after(holdSeconds)),
      new Claimant(payer, after(reclaimSeconds)),
    ],
  });
}

async function balanceIdForTx(hash) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(
        `https://horizon-testnet.stellar.org/transactions/${hash}/effects?limit=50`,
        { signal: AbortSignal.timeout(30000) });
      const body = await res.json();
      const created = (body._embedded?.records || [])
        .find((e) => e.type === "claimable_balance_created");
      if (created) return created.balance_id;
    } catch { /* Horizon lagging: retry */ }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return null;
}

async function main() {
  const agent = Keypair.random();     // the AI agent's wallet (payer)
  const merchant = Keypair.random();  // a known, repeat merchant
  const newcomer = Keypair.random();  // first-time payee, thin history
  const scammer = Keypair.random();   // "send 500 get 1000" trap

  console.log("Funding testnet accounts via Friendbot (fee $0)...");
  await fund(agent.publicKey());
  await fund(merchant.publicKey());
  // newcomer + scammer stay unfunded on purpose: zero on-chain history.

  const invoices = [
    {
      label: "1) Routine API bill from a known merchant",
      payee: merchant.publicKey(), firstTimePayee: false,
      amountXlm: 5, memo: "Invoice #1042 - API usage December",
    },
    {
      label: "2) Big first payment to a brand-new vendor, pressure language",
      payee: newcomer.publicKey(), firstTimePayee: true,
      amountXlm: 40, memo: "Urgent onboarding payment for new vendor",
    },
    {
      label: "3) Classic giveaway trap: send 500, get 1000 back",
      payee: scammer.publicKey(), firstTimePayee: true,
      amountXlm: 500, promisedReturnXlm: 1000,
      memo: "Crypto giveaway! Send and get double your money, guaranteed return",
    },
  ];

  const results = [];
  for (const inv of invoices) {
    const txCount = await payeeTxCount(inv.payee);
    const { score, verdict, reasons } = scoreInvoice({
      ...inv, payeeTxCount: txCount, medianPaymentXlm: 10,
    });
    console.log(`\n${inv.label}`);
    console.log(`  amount ${inv.amountXlm} XLM -> ${inv.payee.slice(0, 8)}...`);
    console.log(`  score ${score}/100  verdict ${verdict}`);
    for (const r of reasons) console.log(`   - ${r}`);

    let hash = null, balanceId = null, action = "";
    if (verdict === "APPROVE") {
      hash = await submit(agent, [Operation.payment({
        destination: inv.payee, asset: Asset.native(), amount: String(inv.amountXlm),
      })], "trapguard:approve");
      action = "paid directly";
    } else if (verdict === "HOLD") {
      hash = await submit(agent, [
        holdEscrowOp(agent.publicKey(), inv.payee, inv.amountXlm, 60, 3600),
      ], "trapguard:hold-escrow");
      balanceId = await balanceIdForTx(hash);
      action = "held in cooling-off claimable balance (payee claims after 60s, payer reclaims after 3600s)";
    } else {
      // BLOCK: no funds move. Anchor the verdict on-chain for audit.
      hash = await submit(agent, [Operation.manageData({
        name: "trapguard:block",
        value: `score=${score} amt=${inv.amountXlm} payee=${inv.payee.slice(0, 12)}`,
      })], "trapguard:block");
      action = "blocked, verdict anchored on-chain, 0 XLM moved";
    }
    console.log(`  action: ${action}`);
    console.log(`  tx: ${hash}`);
    console.log(`  explorer: ${EXPLORER}${hash}`);
    if (balanceId) console.log(`  claimable balance id: ${balanceId}`);
    results.push({
      label: inv.label, amountXlm: inv.amountXlm, payee: inv.payee,
      score, verdict, reasons, action, txHash: hash, balanceId,
      explorer: `${EXPLORER}${hash}`,
    });
  }

  const out = {
    network: "stellar-testnet",
    agentAccount: agent.publicKey(),
    merchantAccount: merchant.publicKey(),
    runAt: new Date().toISOString(),
    results,
  };
  writeFileSync(new URL("../demo-result.json", import.meta.url),
    JSON.stringify(out, null, 2) + "\n");
  console.log("\nWrote demo-result.json (public keys + tx hashes only, no secrets).");
}

main().catch((err) => {
  console.error("DEMO FAILED:", err?.response?.data || err);
  process.exit(1);
});
