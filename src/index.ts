// Ponyo SDK: read a bot's rules and its buy/sell signals from Ponyo's public, read-only API.
// No key needed. Ponyo never places orders through this: you execute with your own keys.

export type StepId = "watch" | "filter" | "think" | "buy" | "sell" | "tell";

export type PluginInstance = {
  id: string;
  type: string;
  params: Record<string, number | string | boolean>;
};

/** A bot's rules, as exported by Ponyo. Carries no owner, wallet or secret. */
export type BotDefinition = {
  name: string;
  asset: string;
  startingUsd: number;
  feeBps: number;
  slippageBps: number;
  steps: Record<StepId, PluginInstance[]>;
};

/** One paper fill. `index` is stable, so you can resume after the last one you handled. `time` is in unix seconds. */
export type Signal = { index: number; time: number; side: "buy" | "sell"; price: number; reason: string };

export type SignalsResponse = {
  botId: string;
  asset: string;
  status: string;
  /** False when prices failed or the bot is paused. Then `signals` is empty: do not trade. */
  usable: boolean;
  source: string;
  updatedAt: number | null;
  signals: Signal[];
};

export class PonyoError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "PonyoError";
  }
}

export type PonyoOptions = {
  /** Defaults to https://useponyo.xyz */
  baseUrl?: string;
  fetch?: typeof fetch;
};

export type WatchOptions = {
  /** Only signals with an index above this. Default -1 (all, subject to maxAgeSec). */
  after?: number;
  /** How often to ask. Ponyo refreshes about every 10 minutes, so faster polling gains nothing. Default 60 000. */
  intervalMs?: number;
  /** Signals older than this are skipped, so a restart never replays old trades. Default 3 hours, same as Ponyo's own live bots. */
  maxAgeSec?: number;
  /** Stop watching. */
  signal?: AbortSignal;
};

export function createPonyo(options: PonyoOptions = {}) {
  const base = (options.baseUrl ?? "https://useponyo.xyz").replace(/\/+$/, "");
  const doFetch = options.fetch ?? globalThis.fetch;

  async function get<T>(path: string, abort?: AbortSignal): Promise<T> {
    const response = await doFetch(base + path, { headers: { accept: "application/json" }, signal: abort });
    const body = (await response.json().catch(() => null)) as ({ ok?: boolean; error?: string } & T) | null;
    if (!response.ok || !body?.ok) throw new PonyoError(body?.error ?? `Ponyo answered ${response.status}.`, response.status);
    return body;
  }

  const botPath = (botId: string) => `/api/bots/${encodeURIComponent(botId)}`;

  /** The bot's rules as JSON. */
  async function getRules(botId: string): Promise<BotDefinition> {
    return (await get<{ bot: BotDefinition }>(`${botPath(botId)}/export`)).bot;
  }

  /** Signals with an index above `after`. Act only when `usable` is true. */
  async function getSignals(botId: string, after = -1, abort?: AbortSignal): Promise<SignalsResponse> {
    const { botId: id, asset, status, usable, source, updatedAt, signals } = await get<SignalsResponse>(`${botPath(botId)}/signals?after=${after}`, abort);
    return { botId: id, asset, status, usable, source, updatedAt, signals };
  }

  /**
   * Yields each new usable signal once, oldest first. Network errors, rate limits and server errors are retried
   * on the next poll; an unknown bot (404) throws. Ends when `signal` aborts.
   */
  async function* watchSignals(botId: string, watch: WatchOptions = {}): AsyncGenerator<Signal> {
    const { intervalMs = 60_000, maxAgeSec = 3 * 3600, signal: abort } = watch;
    let after = watch.after ?? -1;
    while (!abort?.aborted) {
      try {
        const result = await getSignals(botId, after, abort);
        for (const item of result.signals) {
          after = Math.max(after, item.index);
          if (Date.now() / 1000 - item.time <= maxAgeSec) yield item;
        }
      } catch (error) {
        if (abort?.aborted) return;
        if (error instanceof PonyoError && error.status === 404) throw error;
      }
      await sleep(intervalMs, abort);
    }
  }

  return { getRules, getSignals, watchSignals };
}

function sleep(ms: number, abort?: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(finish, ms);
    abort?.addEventListener("abort", finish, { once: true });
    function finish() {
      clearTimeout(timer);
      abort?.removeEventListener("abort", finish);
      done();
    }
  });
}
