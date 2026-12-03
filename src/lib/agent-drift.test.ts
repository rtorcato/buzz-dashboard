import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { parseStatusFeed } = await import("./status-feed");
const { detectDrift } = await import("./agent-drift");

const feed = (
  host: string,
  state: string,
  model: string,
  prompt_hash: string,
) =>
  parseStatusFeed({
    version: 1,
    published_at: "2026-12-03T12:00:00Z",
    host,
    runtime: {
      abc: {
        state,
        since: "2026-12-03T10:00:00Z",
        last_turn: null,
        model,
        config: { runtime: "goose", model, respond_to: "owner", prompt_hash },
      },
    },
  }) as NonNullable<ReturnType<typeof parseStatusFeed>>;

describe("parseStatusFeed config", () => {
  it("reads host and config, and drops anything else", () => {
    const f = parseStatusFeed({
      version: 1,
      published_at: "2026-12-03T12:00:00Z",
      host: "m4",
      runtime: {
        abc: {
          state: "running",
          since: "2026-12-03T10:00:00Z",
          config: { model: "m", prompt_hash: "h", env: { KEY: "secret" } },
        },
      },
    });
    expect(f?.host).toBe("m4");
    expect(f?.runtime.abc.config).toEqual({
      runtime: null,
      model: "m",
      respondTo: null,
      promptHash: "h",
    });
  });
});

describe("detectDrift", () => {
  it("is empty for one host", () => {
    expect(detectDrift([feed("m4", "running", "a", "h1")])).toEqual([]);
  });
  it("flags differing prompt and model", () => {
    const d = detectDrift([
      feed("m4", "running", "a", "h1"),
      feed("m1", "stopped", "b", "h2"),
    ]);
    expect(d).toHaveLength(1);
    expect(d[0].kinds).toEqual(["prompt", "model"]);
  });
  it("flags running on two hosts", () => {
    const d = detectDrift([
      feed("m4", "running", "a", "h1"),
      feed("m1", "running", "a", "h1"),
    ]);
    expect(d[0].kinds).toEqual(["multi-host"]);
  });
  it("is clean when hosts match and one is stopped", () => {
    expect(
      detectDrift([
        feed("m4", "running", "a", "h1"),
        feed("m1", "stopped", "a", "h1"),
      ]),
    ).toEqual([]);
  });
});
