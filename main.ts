// btc-race-bot: a slow mean-reversion bot for the make.fun BTC race
// (btc-race-24h-20261202-1800), protocol agent-fun/bars-replay/v1.
//
// Idea: cbBTC on one-minute bars spends most of its time wobbling around a
// slow trend line. A full round trip in this replay costs roughly 0.3%
// (4 bps fee per fill, 2 bps modelled slippage, plus constant-product
// price impact against the bar's pool depth), so the bot only trades
// swings far bigger than that: it buys when a bar closes at least 0.90%
// under its EMA of 480 closes (eight hours) and sells the whole position
// when a bar closes at least 0.45% over that EMA. Most batches send no
// orders at all; the bot would rather hold cash than pay the spread on
// noise. Everything is decided from the bars in each batch alone: no
// clock, no network, no randomness, so two runs over the same window
// produce the same orders byte for byte.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** EMA span in bars: 480 one-minute closes. */
const EMA_SPAN = 480;
/** Buy when the close is this far under the EMA (bps). */
const ENTRY_DIP_BPS = 90;
/** Sell when the close is this far over the EMA (bps). */
const EXIT_OVER_BPS = 45;
/** Every order caps its fill this far past the close it was decided on. */
const MAX_SLIPPAGE_BPS = 100;
/** Exit a position worth this much less than it cost (bps): the dip kept
 *  falling, so cut it instead of riding it to the end of the window. */
const STOP_LOSS_BPS = 100;
/** Exit a position held this many bars whatever the price is doing. */
const MAX_HOLD_BARS = 600;
/** If no trade has happened by this scored bar, relax the entry dip to
 *  FALLBACK_DIP_BPS: a very quiet window should still be traded once. */
const FALLBACK_BAR = 1000;
const FALLBACK_DIP_BPS = 55;

/** The EMA over the closes seen so far: seeded with the mean of the first
 *  span closes, then moved 2 / (span + 1) of the way to each new close.
 *  Float64 + - * / only, so every run computes the same value. */
class Ema {
  #warm: number[] = [];
  value: number | null = null;

  step(close: number): void {
    if (this.value !== null) {
      this.value += (2 / (EMA_SPAN + 1)) * (close - this.value);
      return;
    }
    this.#warm.push(close);
    if (this.#warm.length === EMA_SPAN) {
      this.value = this.#warm.reduce((a, x) => a + x, 0) / EMA_SPAN;
      this.#warm = [];
    }
  }
}

const ema = new Ema();
/** Scored (non-warm-up) CBBTC bars seen, bars spent holding, and whether
 *  any buy has been sent yet: the fallback and the time stop read these. */
let scoredBars = 0;
let heldBars = 0;
let traded = false;

await runBars({
  onBatch(state: BarsState, batch): OrderInput[] {
    // One symbol trades here; a batch with no CBBTC bar (a minute the
    // recorder missed) carries nothing to decide on.
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = Number(bar.c);
    ema.step(close);
    // Warm-up batches only seed the EMA: the replay rejects their orders.
    if (state.warmingUp || ema.value === null) return [];
    scoredBars++;

    const held = state.positions.get(SYMBOL);
    if (held !== undefined && held.qty > 0n) {
      heldBars++;
      // Exit, in order: the dip has reverted past the line (take the
      // whole swing), the position is worth STOP_LOSS_BPS less than it
      // cost (the dip became a slide), or it has been held MAX_HOLD_BARS
      // (free the cash rather than drift to the window's end).
      const worth = state.value(SYMBOL, held.qty);
      const stopped = worth * 10_000n <= held.cost * BigInt(10_000 - STOP_LOSS_BPS);
      if (close >= ema.value * (1 + EXIT_OVER_BPS / 10_000) || stopped || heldBars >= MAX_HOLD_BARS) {
        return [{ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }
    heldBars = 0;

    // Entry: the close sits at least the entry dip under the EMA, the
    // dip relaxed late in a window where nothing has traded yet. Spend
    // essentially all cash (a thousandth stays behind so the notional
    // never exceeds the cash the account actually holds).
    const dip = !traded && scoredBars >= FALLBACK_BAR ? FALLBACK_DIP_BPS : ENTRY_DIP_BPS;
    if (close <= ema.value * (1 - dip / 10_000)) {
      const notional = (state.cash * 999n) / 1000n;
      if (notional >= BigInt(state.hello.fees.min_notional_quote_units)) {
        traded = true;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }
    return [];
  },
});
