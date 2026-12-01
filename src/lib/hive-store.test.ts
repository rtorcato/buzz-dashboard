import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "./relay";

vi.mock("server-only", () => ({}));
// Paging needs 1000+ events; signing that many takes seconds, so that test
// switches verification off. Every other test checks real signatures.
const verify = vi.hoisted(() => ({ skip: false }));
vi.mock("./relay", async (importOriginal) => {
  const real = await importOriginal<typeof import("./relay")>();
  return {
    ...real,
    verifyEvent: (e: NostrEvent) => verify.skip || real.verifyEvent(e),
  };
});

const { signEvent } = await import("./relay");
const {
  BuzzRelaySource,
  DROP_LIMIT,
  IDLE_PROBE_MS,
  LIVE_RETRY_MS,
  OVERLAP_S,
  POLL_MS,
  PROBE_TIMEOUT_MS,
  RELAY_CAP,
} = await import("./hive-source");
const { HiveStore } = await import("./hive-store");

const OWNER = "a".repeat(64);
const env = {
  buzzRelayUrl: "wss://relay.example",
  buzzPrivateKey: "11".repeat(32),
};
const KEY = "22".repeat(32);
// Noon, 1 Dec 2026, local time: the 7-day window starts at midnight 25 Nov.
const T0 = new Date(2026, 11, 1, 12).getTime();
const s = (ms: number) => Math.floor(ms / 1000);

const message = (text: string, at: number) =>
  signEvent(KEY, 9, [["h", "chan"]], text, at);
const profile = (name: string, at: number) =>
  signEvent(KEY, 0, [], JSON.stringify({ name }), at);

type Sent = unknown[];
type Script = (socket: FakeSocket, msg: Sent) => void;

let sockets: FakeSocket[] = [];
let script: Script = () => {};

class FakeSocket {
  static CLOSED = 3;
  onmessage?: (m: { data: string }) => void;
  onerror?: () => void;
  onclose?: () => void;
  sent: Sent[] = [];
  closed = false;
  constructor(public url: string) {
    sockets.push(this);
    queueMicrotask(() => this.emit(["AUTH", "challenge"]));
  }
  emit(msg: unknown[]) {
    if (!this.closed) this.onmessage?.({ data: JSON.stringify(msg) });
  }
  send(raw: string) {
    const msg = JSON.parse(raw) as Sent;
    this.sent.push(msg);
    if (msg[0] === "AUTH") this.emit(["OK", "auth", true]);
    else script(this, msg);
  }
  close() {
    this.closed = true;
  }
  /** The relay hangs up. */
  drop() {
    this.onclose?.();
    this.closed = true;
  }
  reqs() {
    return this.sent.filter((m) => m[0] === "REQ");
  }
}

/** Answers every REQ from `events`, filtered like a relay, then EOSE. */
const serve =
  (events: () => NostrEvent[]): Script =>
  (socket, msg) => {
    if (msg[0] !== "REQ") return;
    const [, id, ...filters] = msg as [
      string,
      string,
      ...{ kinds: number[]; since?: number; until?: number }[],
    ];
    for (const f of filters) {
      const hits = events()
        .filter(
          (e) =>
            f.kinds.includes(e.kind) &&
            (f.since === undefined || e.created_at >= f.since) &&
            (f.until === undefined || e.created_at <= f.until),
        )
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, RELAY_CAP);
      for (const e of hits) socket.emit(["EVENT", id, e]);
    }
    socket.emit(["EOSE", id]);
  };

const flush = () => vi.advanceTimersByTimeAsync(0);

function makeStore() {
  const source = new BuzzRelaySource(env, {
    now: () => Date.now(),
    random: () => 0,
  });
  const store = new HiveStore(OWNER, env.buzzRelayUrl, source, () =>
    Date.now(),
  );
  store.start();
  return store;
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  vi.stubGlobal("WebSocket", FakeSocket);
  sockets = [];
  verify.skip = false;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("HiveStore with the Buzz relay source", () => {
  it("backfills, stays subscribed, and applies live events on one connection", async () => {
    const stored = [
      profile("Woz", s(T0) - 3600),
      message("older", s(T0) - 600),
    ];
    script = serve(() => stored);
    const store = makeStore();
    await flush();

    expect(store.getStatus()).toMatchObject({ state: "live", mode: "live" });
    expect(store.hive()?.feed.map((f) => f.text)).toEqual(["older"]);
    // One REQ with every hive filter; the kind 9 one starts at the window.
    const [req] = sockets[0].reqs();
    expect(req.slice(2)).toEqual([
      { kinds: [0] },
      { kinds: [39000] },
      { kinds: [13535] },
      { kinds: [9], since: s(new Date(2026, 10, 25).getTime()) },
    ]);

    // Live: a new message and a renamed profile arrive on the open REQ.
    sockets[0].emit(["EVENT", "hive", message("newer", s(T0) - 10)]);
    sockets[0].emit(["EVENT", "hive", profile("Wozniak", s(T0) - 5)]);
    const hive = store.hive();
    expect(hive?.feed.map((f) => [f.author, f.text])).toEqual([
      ["Wozniak", "newer"],
      ["Wozniak", "older"],
    ]);
    // A stale copy of the profile doesn't win back.
    sockets[0].emit(["EVENT", "hive", profile("Woz", s(T0) - 3600)]);
    expect(store.hive()).toBe(hive);

    expect(sockets).toHaveLength(1);
    expect(sockets[0].closed).toBe(false);
    store.stop();
  });

  it("drops events whose signature doesn't check out", async () => {
    const good = message("good", s(T0) - 60);
    const forged = { ...message("forged", s(T0) - 30), content: "edited" };
    script = serve(() => [good, forged]);
    const store = makeStore();
    await flush();
    expect(store.hive()?.feed.map((f) => f.text)).toEqual(["good"]);
    store.stop();
  });

  it("reconnects after a drop, asks only for what's new, and serves the stale hive meanwhile", async () => {
    const stored = [message("one", s(T0) - 600)];
    script = serve(() => stored);
    const store = makeStore();
    await flush();
    const before = store.hive();

    sockets[0].drop();
    expect(store.getStatus().state).toBe("reconnecting");
    // Readers during the reconnect get the last hive and open nothing.
    await Promise.all([store.whenSettled(), store.whenSettled()]);
    expect(store.hive()).toBe(before);
    expect(store.freshAt()).toBe(T0);
    expect(sockets).toHaveLength(1);

    stored.push(message("two", s(T0) - 5));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(2);
    const [req] = sockets[1].reqs();
    expect(req[5]).toEqual({ kinds: [9], since: s(T0) - 600 - OVERLAP_S });
    expect(store.getStatus().state).toBe("live");
    expect(store.hive()?.feed.map((f) => f.text)).toEqual(["two", "one"]);
    store.stop();
  });

  it("waits as long as a rate-limited relay asks before the next attempt", async () => {
    let first = true;
    script = (socket, msg) => {
      if (msg[0] !== "REQ") return;
      if (first) {
        first = false;
        socket.emit([
          "CLOSED",
          "hive",
          "rate-limited: quota exceeded; retry in 3s",
        ]);
      } else socket.emit(["EOSE", "hive"]);
    };
    const store = makeStore();
    await flush();
    expect(store.getStatus()).toMatchObject({
      state: "down",
      error: "Buzz relay is busy, retrying",
    });

    await vi.advanceTimersByTimeAsync(2999);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets).toHaveLength(2);
    expect(store.getStatus().state).toBe("live");
    store.stop();
  });

  it("prunes messages that leave the 7-day window", async () => {
    const old = message("old", s(T0) - 6 * 86_400);
    script = serve(() => [old]);
    const store = makeStore();
    await flush();
    expect(store.newest(9)).toBe(old.created_at);

    // Two days on, the message is older than the window's first midnight.
    vi.setSystemTime(T0 + 2 * 86_400_000);
    store.prune();
    expect(store.newest(9)).toBeUndefined();
    // And a late copy of it isn't taken back in.
    store.add([old]);
    expect(store.newest(9)).toBeUndefined();
    store.stop();
  });

  it("falls back to Poll after three drops in five minutes, then retries Live", async () => {
    const stored = [message("one", s(T0) - 600)];
    script = serve(() => stored);
    const store = makeStore();
    await flush();

    for (let i = 0; i < DROP_LIMIT; i++) {
      sockets[sockets.length - 1].drop();
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(store.getStatus().mode).toBe("poll");
    const polls = sockets.length;

    // The first poll tick: one read of what's new, then the socket closes.
    stored.push(message("two", s(Date.now()) - 1));
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(sockets).toHaveLength(polls + 1);
    const poll = sockets[sockets.length - 1];
    expect(poll.closed).toBe(true);
    expect((poll.reqs()[0][5] as { since: number }).since).toBe(
      s(T0) - 600 - OVERLAP_S,
    );
    expect(store.getStatus()).toMatchObject({ state: "live", mode: "poll" });
    expect(store.hive()?.feed.map((f) => f.text)).toEqual(["two", "one"]);

    // After the cool-down the next tick goes Live again and stays open.
    await vi.advanceTimersByTimeAsync(LIVE_RETRY_MS);
    const last = sockets[sockets.length - 1];
    expect(store.getStatus().mode).toBe("live");
    expect(last.closed).toBe(false);
    store.stop();
  });

  it("probes a quiet live socket and keeps it when the relay answers", async () => {
    const stored = [message("one", s(T0) - 600)];
    script = serve(() => stored);
    const store = makeStore();
    await flush();

    // A live event pushes the idle window back.
    await vi.advanceTimersByTimeAsync(IDLE_PROBE_MS - 1000);
    sockets[0].emit(["EVENT", "hive", message("two", s(Date.now()))]);
    await vi.advanceTimersByTimeAsync(IDLE_PROBE_MS - 1000);
    expect(sockets[0].reqs()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1000);
    const [, probe] = sockets[0].reqs();
    expect(probe[1]).toMatch(/^probe-/);
    expect(probe[2]).toEqual({ kinds: [0], limit: 1, since: s(Date.now()) });
    // serve() answered with EOSE, so the probe sub is closed again.
    expect(sockets[0].sent.at(-1)).toEqual(["CLOSE", probe[1]]);

    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS * 2);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].closed).toBe(false);
    expect(store.getStatus().state).toBe("live");
    store.stop();
  });

  it("fails a half-open live socket that doesn't answer the probe, then reconnects", async () => {
    const stored = [message("one", s(T0) - 600)];
    const answer = serve(() => stored);
    // The first socket goes silent after backfill: it never answers a probe.
    script = (socket, msg) => {
      if (socket === sockets[0] && String(msg[1]).startsWith("probe-")) return;
      answer(socket, msg);
    };
    const store = makeStore();
    await flush();
    expect(store.getStatus().state).toBe("live");

    await vi.advanceTimersByTimeAsync(IDLE_PROBE_MS);
    expect(sockets[0].reqs()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS - 1);
    expect(sockets[0].closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets[0].closed).toBe(true);
    expect(store.getStatus()).toMatchObject({
      state: "reconnecting",
      error: "Buzz relay stopped responding",
    });

    // The normal reconnect path: back-off, then a fresh live subscription.
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(2);
    expect(store.getStatus()).toMatchObject({ state: "live", mode: "live" });
    expect(sockets[1].closed).toBe(false);
    store.stop();
  });

  it("pages a kind past the relay cap on the same connection", async () => {
    verify.skip = true;
    // Unsigned: signing 1200 events took over 5 s on the CI runner.
    const msg = (id: string, at: number): NostrEvent => ({
      id,
      pubkey: "22".repeat(32),
      created_at: at,
      kind: 9,
      tags: [["h", "chan"]],
      content: "x",
      sig: "",
    });
    // 1200 messages: a full page reaching back 3 days, then the rest.
    const all = [
      ...Array.from({ length: RELAY_CAP }, (_, i) =>
        msg(`a${i}`, s(T0) - 60 - i),
      ),
      ...Array.from({ length: 200 }, (_, i) =>
        msg(`b${i}`, s(T0) - 3 * 86_400 - i),
      ),
    ];
    script = serve(() => all);
    const store = makeStore();
    await flush();

    expect(sockets).toHaveLength(1);
    const pages = sockets[0].reqs().slice(1);
    expect(pages).toHaveLength(1);
    expect(pages[0][2]).toMatchObject({ kinds: [9], until: s(T0) - 60 - 999 });
    expect(store.hive()?.feed).toHaveLength(RELAY_CAP);
    expect(store.getStatus().state).toBe("live");
    store.stop();
  });
});
