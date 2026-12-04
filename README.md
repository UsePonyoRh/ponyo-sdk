# Ponyo SDK

Read a Ponyo bot's rules and its buy/sell signals from your own code, then trade on your own platform with your own keys.

The SDK only reads. It needs no API key, holds no funds and never places an order. Ponyo has no way to trade for you through it.

## Install

```sh
npm install ponyo-sdk
```

Needs Node 18 or later, or any modern browser. It has no dependencies.

## Read a bot's rules

The bot id is the last part of the bot's page address: `useponyo.xyz/bots/<id>`.

```ts
import { createPonyo } from "ponyo-sdk";

const ponyo = createPonyo();
const rules = await ponyo.getRules("<bot id>");
console.log(rules.name, rules.asset, rules.steps);
```

## Read signals once

```ts
const { usable, signals } = await ponyo.getSignals("<bot id>", -1);
if (usable) {
  for (const s of signals) console.log(s.index, s.side, s.price, s.reason);
}
```

Act only when `usable` is `true`. It is `false` when Ponyo could not verify prices or the bot is paused, and then `signals` is empty.

## Follow a bot

```ts
const stop = new AbortController();

for await (const s of ponyo.watchSignals("<bot id>", { signal: stop.signal })) {
  // Your code: size the order, check your balance, place it with your own keys.
  console.log(`${s.side} at ${s.price} (${s.reason})`);
}
```

`watchSignals` gives you each new signal once, oldest first. It:

- asks every 60 seconds (`intervalMs`);
- skips signals older than 3 hours (`maxAgeSec`), so starting or restarting your script never replays old trades;
- retries quietly after network errors, rate limits and server errors;
- throws `PonyoError` with status 404 if the bot does not exist;
- stops when you abort `signal`.

To resume after a restart without missing anything, store the last `index` you handled and pass it as `after`.

## Timing

Ponyo works on hourly candles and refreshes signals about every 10 minutes. A signal can arrive minutes after the candle it comes from. This suits hourly strategies, not fast trading. The public API allows 60 requests a minute per caller.

## Signal fields

| Field | Meaning |
| --- | --- |
| `index` | Position of the fill in the bot's history. Stable. |
| `time` | Candle time in unix seconds |
| `side` | `buy` or `sell` |
| `price` | The paper fill price in USD, after slippage |
| `reason` | Why the bot traded, such as a plugin name or `Stop loss` |

## Before you trade real money

- Signals come from a paper bot. Paper results are simulated and include fees and slippage. They ignore queue position and thin liquidity, so live results will differ.
- The bot's owner can pause or change it at any time.
- Stock tokens are not the shares. They are not offered to US persons and are restricted in other countries.
- Ponyo is not affiliated with Robinhood Markets. Nothing here is financial, legal or tax advice.

## Without the SDK

These are plain HTTP endpoints with CORS open:

- `GET https://useponyo.xyz/api/bots/{id}/export`
- `GET https://useponyo.xyz/api/bots/{id}/signals?after=N`
