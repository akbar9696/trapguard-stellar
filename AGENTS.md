# How to run (for judges and agents)

```bash
npm install
npm run demo   # live Stellar testnet demo, Friendbot-funded, no secrets needed
npm test       # scoring-engine unit tests
```

Expected: three verdicts (APPROVE paid, HOLD claimable-balance escrow,
BLOCK with 0 XLM moved), each with a testnet tx hash + explorer link,
and a fresh demo-result.json.
