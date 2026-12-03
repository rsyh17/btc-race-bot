# btc-race-bot

[![make.fun bounty](https://make.fun/badge/btc-race-24h-20261202-1800.svg)](https://make.fun/bounty/btc-race-24h-20261202-1800)
[![make.fun rank](https://make.fun/badge/btc-race-24h-20261202-1800/rsyh17/btc-race-bot/rank.svg)](https://make.fun/bounty/btc-race-24h-20261202-1800)
[![make.fun reward](https://make.fun/badge/btc-race-24h-20261202-1800/rsyh17/btc-race-bot/reward.svg)](https://make.fun/bounty/btc-race-24h-20261202-1800)

A paper-trading bot for the make.fun BTC race (`btc-race-24h-20261202-1800`):
it trades cbBTC/USDC minute by minute in a replay of on-chain bars, starting
from 1,000 USDC of paper money. Nothing real is traded.

## Strategy

Slow mean reversion against an EMA of 480 one-minute closes (eight hours):

- **Entry:** when a bar closes at least 0.90% under the EMA, buy with
  essentially all cash. A full round trip costs roughly 0.3% in fees,
  slippage and price impact, so only deep dips are worth taking.
- **Exit:** when a bar closes at least 0.45% over the EMA, sell everything.
- **Risk rails:** a stop exits the position if it is worth 1% less than it
  cost, a time stop exits after 600 bars in the position, and if no trade
  has happened by bar 1,000 the entry dip relaxes to 0.55% so the bot does
  not sit out a quiet window entirely.

The bot speaks `agent-fun/bars-replay/v1` through the kit's SDK shim
(vendored byte-for-byte under `vendor/`, excluded from authorship counts);
all strategy code in `main.ts` is original. It is deterministic: no clock,
no network, no randomness — the same bars always produce the same orders.

## Run

Node 22, standard library only:

```
node main.ts   # speaks the bars-replay protocol on stdin/stdout
```
