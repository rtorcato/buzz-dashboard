import { describe, expect, it } from "vitest";
import { headerStale, STALE_AFTER_MS } from "./age";

const OLD = STALE_AFTER_MS + 1;
const liveFeed = { mode: "live" as const, state: "live" as const };

describe("headerStale", () => {
  it("stays fresh on a quiet Live page while the stream and feed are live (#218)", () => {
    expect(headerStale({ ageMs: OLD, streaming: true, feed: liveFeed })).toBe(
      false,
    );
  });

  it("falls back to the age when the stream is down, the feed isn't live, or it polls", () => {
    expect(headerStale({ ageMs: OLD, streaming: false, feed: liveFeed })).toBe(
      true,
    );
    expect(
      headerStale({
        ageMs: OLD,
        streaming: true,
        feed: { mode: "live", state: "reconnecting" },
      }),
    ).toBe(true);
    expect(
      headerStale({
        ageMs: OLD,
        streaming: true,
        feed: { mode: "poll", state: "live" },
      }),
    ).toBe(true);
    expect(headerStale({ ageMs: OLD, streaming: true, feed: null })).toBe(true);
    expect(headerStale({ ageMs: 1000, streaming: false, feed: null })).toBe(
      false,
    );
  });
});
