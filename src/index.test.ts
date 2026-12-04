import { describe, expect, it } from "vitest";
import { createPonyo, PonyoError, type Signal } from "./index";

const now = () => Math.floor(Date.now() / 1000);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function fakeFetch(handler: (url: URL) => Response) {
  const urls: URL[] = [];
  const fn = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    urls.push(url);
    return handler(url);
  }) as typeof fetch;
  return { fn, urls };
}

describe("ponyo sdk", () => {
  it("unwraps the exported rules", async () => {
    const { fn, urls } = fakeFetch(() => json({ ok: true, version: 1, bot: { name: "ETH dip", asset: "ETH" } }));
    const bot = await createPonyo({ baseUrl: "https://example.test/", fetch: fn }).getRules("a b");
    expect(bot.name).toBe("ETH dip");
    expect(urls[0].href).toBe("https://example.test/api/bots/a%20b/export");
  });

  it("throws the server's error with its status", async () => {
    const { fn } = fakeFetch(() => json({ ok: false, error: "Bot not found." }, 404));
    const error = await createPonyo({ fetch: fn }).getSignals("x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PonyoError);
    expect((error as PonyoError).status).toBe(404);
    expect((error as PonyoError).message).toBe("Bot not found.");
  });

  it("watches: skips old signals, advances the cursor, retries errors, stops on abort", async () => {
    const pages: Response[] = [
      json({ ok: true, usable: true, signals: [{ index: 0, time: now() - 86_400, side: "buy" }, { index: 1, time: now() - 60, side: "sell" }] }),
      json({ ok: false, error: "Too many requests." }, 429),
      json({ ok: true, usable: true, signals: [{ index: 2, time: now(), side: "buy" }] }),
    ];
    const { fn, urls } = fakeFetch(() => pages.shift() ?? json({ ok: true, usable: true, signals: [] }));
    const abort = new AbortController();
    const seen: Signal[] = [];
    for await (const signal of createPonyo({ fetch: fn }).watchSignals("bot", { intervalMs: 1, signal: abort.signal })) {
      seen.push(signal);
      if (seen.length === 2) abort.abort();
    }
    expect(seen.map((s) => s.index)).toEqual([1, 2]);
    expect(urls.map((u) => u.searchParams.get("after"))).toEqual(["-1", "1", "1"]);
  });
});
