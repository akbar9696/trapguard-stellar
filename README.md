# TrapGuard Stellar

**A cooling-off payment guard for AI agents that pay on Stellar.**

Agents got wallets in 2026 (x402, MPP). The next problem is obvious to
anyone who has watched a human fall for *"send $500, get $1,000 back"*:
an agent with a wallet will pay a trap invoice at machine speed, with no
gut feeling and no cooling-off period. TrapGuard is the gut feeling,
enforced by the Stellar protocol itself.

## What it does

TrapGuard scores every invoice an agent is about to pay (0-100) from
signals a scammer cannot easily fake all at once:

- **Promised-return multiple** — "send 500, get 1000" (+45)
- **Trap language** in the memo — *double your money, guaranteed return,
  gift card, unlock fee, urgent, act now...* (up to +45)
- **First-time payee** (+20)
- **Payee on-chain history depth**, read live from Horizon (+15 if the
  account has almost no transactions)
- **Amount anomaly** vs the payer's median payment (up to +25)

Then it acts on the verdict, on-chain:

| Verdict | Score | What happens |
|---|---|---|
| `APPROVE` | < 30 | Normal Stellar payment, paid directly |
| `HOLD` | 30-59 | **Cooling-off escrow**: a claimable balance the payee can only claim after a delay; the payer can reclaim later. A human or second agent gets time to veto. Predicates are enforced by the protocol, not our server. |
| `BLOCK` | >= 60 | No funds move. The verdict is anchored on-chain via `manageData` so the decision itself is auditable. |

## Who it is for

- Builders giving AI agents Stellar wallets (x402 / MPP agent payments)
  who need a guardrail between "the model decided to pay" and "money gone".
- Wallet / payments apps that want a reversible-by-default first payment
  to a new payee instead of an instant, final one.

## Proof it runs (Stellar testnet, 27 Dec 2026)

One live run, three invoices, three verdicts — all verifiable:

1. **APPROVE** (score 15) — 5 XLM API bill to a known merchant, paid directly.
   Tx [`89a59e88...`](https://stellar.expert/explorer/testnet/tx/89a59e8814394b050e6f5986501ce0a2fee76599c962adecba6fe299b9a5f836)
2. **HOLD** (score 50) — 40 XLM to a brand-new vendor with pressure
   language, held in a claimable balance
   `000000003dbdc4e840b19cf46fb7144e42d0a620ff2ff2a7ee5859f6ffd4cf05b2f90b9f`
   (payee claims after 60s, payer reclaims after 3600s).
   Tx [`fe1f1e10...`](https://stellar.expert/explorer/testnet/tx/fe1f1e10c1b2075d11368fea7a1855e1bd913e0275639e45745df20554d5ba66)
3. **BLOCK** (score 100) — "send 500, get 1000 back" giveaway trap,
   0 XLM moved, verdict anchored on-chain.
   Tx [`2c8286a5...`](https://stellar.expert/explorer/testnet/tx/2c8286a5d3fb3782b7de125ce6de436159c272758844059748bc532a4af78283)

Agent account: `GAZWLWLQEVRZBE35QZPBE7CBUPXT3N5YG7TOTUNCR3FG7JSX5SQBNVUZ`
Full machine-readable record: [`demo-result.json`](demo-result.json)

## How to run

Requires Node.js >= 18. No API keys, no secrets, no mainnet funds —
the demo generates throwaway testnet accounts and funds them with
Friendbot.

```bash
npm install
npm run demo   # live testnet run: APPROVE + HOLD escrow + BLOCK
npm test       # 5 unit tests for the scoring engine
```

`npm run demo` prints each verdict with its reasons, the transaction
hash, an explorer link, and writes `demo-result.json`. Secrets are
generated in memory only and never written to disk.

There is also a static scorer UI in [`public/index.html`](public/index.html)
(open it in a browser, paste an invoice, get a verdict) for a quick feel
of the rules without touching the network.

## Honest scope

- **Real and working:** the scoring engine, live Horizon payee-history
  lookup, direct payments, claimable-balance cooling-off escrow with
  time predicates, on-chain verdict anchoring, unit tests.
- **Not built yet (roadmap, not claimed):** a Soroban policy contract so
  the *agent itself* cannot bypass the guard; stablecoin (USDC) amounts
  instead of XLM; allowlists / per-merchant limits; a human veto
  notification channel during the HOLD window; mainnet deployment.
- The scoring rules are heuristics, tuned for the classic money-trap
  patterns (giveaway doubling, unlock fees, gift cards, urgency). They
  are a seatbelt, not a proof of safety.

## Layout

```
src/guard.js        scoring engine (pure, deterministic, unit-tested)
src/demo.js         live testnet demo (Friendbot -> 3 verdicts -> tx hashes)
test/guard.test.js  5 tests
public/index.html   static scorer UI
demo-result.json    record of the verified 27 Dec 2026 run
```

## License

MIT
