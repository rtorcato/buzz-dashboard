import "server-only";

import {
  type AuthSigner,
  type Filter,
  isRateLimited,
  type NostrEvent,
  retryAfterMs,
  signAuthEvent,
  verifyEvent,
} from "./relay";

// #218: the hive store is fed by a source adapter, so the store, buildHive,
// the SSE route and ingest never talk to the relay. Live keeps one
// subscription open; Poll reads what's new on a timer over a connection that
// closes at EOSE. Other sources (the dashboard is meant to become a
// multi-source hub) implement the same interface.

export type SourceMode = "live" | "poll";

/** What a source tells the store about itself. */
export type SourceStatus = {
  mode: SourceMode;
  /** True once a backfill or poll reached EOSE; false while retrying. */
  ok: boolean;
  /** Why the last attempt failed, worded for the page. */
  error?: string;
};

/** The store, as a source sees it. */
export type HiveSink = {
  /** Verified events, in any order; the store dedupes. */
  add(events: NostrEvent[]): void;
  /** The newest stored created_at for a kind, or undefined if none. */
  newest(kind: number): number | undefined;
  /** Unix seconds: kind 9 before this is outside the window. */
  windowStart(): number;
  status(status: SourceStatus): void;
};

export type HiveSource = {
  start(sink: HiveSink): void;
  stop(): void;
};

type RelayEnv = Parameters<typeof signAuthEvent>[0];

// The relay returns at most 1000 events per filter, newest first (seen
// 2026-10-19), so a busy week is read in pages, as queryAll does.
export const RELAY_CAP = 1000;
export const MAX_PAGES = 10;
/** Kinds the hive reads: profiles, channels, the archive list, messages. */
export const HIVE_KINDS = [0, 39000, 13535, 9] as const;
/** Re-read this much before the newest stored event; dedupe drops repeats. */
export const OVERLAP_S = 60;
/** A connection that hasn't reached EOSE by now has failed. */
export const SYNC_TIMEOUT_MS = 15_000;
export const BACKOFF_BASE_MS = 1_000;
export const BACKOFF_CAP_MS = 60_000;
export const POLL_MS = 60_000;
/** Live drops this many times within DROP_WINDOW_MS → switch to Poll. */
export const DROP_LIMIT = 3;
export const DROP_WINDOW_MS = 5 * 60_000;
/** After falling back to Poll, try Live again after this long. */
export const LIVE_RETRY_MS = 15 * 60_000;
/**
 * #228: Live with no frame for this long sends a probe REQ. A half-open
 * socket never errors or closes, so silence alone can't tell a quiet hive
 * from a dead connection; the relay answering the probe can.
 */
export const IDLE_PROBE_MS = 90_000;
/** A probe with no EOSE by now fails the connection into the reconnect path. */
export const PROBE_TIMEOUT_MS = 15_000;

/** The message a page shows for a relay failure. */
export function failureText(message: string): string {
  return isRateLimited(message) ? "Buzz relay is busy, retrying" : message;
}

/** Exponential back-off with jitter: 1 s, 2 s, 4 s … capped at 60 s. */
export function backoffMs(attempt: number, random = Math.random): number {
  const full = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** attempt);
  return Math.round(full / 2 + (random() * full) / 2);
}

/** The filters for one sync: everything new since what the sink holds. */
export function syncFilters(sink: HiveSink): Filter[] {
  return HIVE_KINDS.map((kind) => {
    const newest = sink.newest(kind);
    const since =
      kind === 9
        ? Math.max(sink.windowStart(), (newest ?? 0) - OVERLAP_S)
        : newest === undefined
          ? undefined
          : newest - OVERLAP_S;
    return since === undefined ? { kinds: [kind] } : { kinds: [kind], since };
  });
}

type Count = { n: number; oldest: number };

type ConnHandlers = {
  onEvents(events: NostrEvent[]): void;
  onSynced(): void;
  onFail(message: string): void;
};

/**
 * One relay connection, one AUTH. Sends the sync filters as one REQ; a filter
 * that hits the relay cap is paged back with `until` on short-lived REQs.
 * With `keepOpen` the main REQ stays open after EOSE and live events stream
 * in; without it the socket closes once every page is in.
 */
class RelayConn {
  private ws: WebSocket;
  private done = false;
  private synced = false;
  private timer: ReturnType<typeof setTimeout>;
  /** Open REQs: "hive" plus any pages, with what each has received per kind. */
  private subs = new Map<
    string,
    { kind?: number; page: number; counts: Map<number, Count> }
  >();
  private pageSeq = 0;
  /** #228 watchdog: fires a probe after IDLE_PROBE_MS without a frame. */
  private idle?: ReturnType<typeof setTimeout>;
  /** The open probe's sub id and its EOSE deadline. */
  private probe?: { id: string; deadline: ReturnType<typeof setTimeout> };
  private probeSeq = 0;

  constructor(
    env: RelayEnv,
    private filters: Filter[],
    private keepOpen: boolean,
    private sign: AuthSigner,
    private on: ConnHandlers,
  ) {
    this.ws = new WebSocket(env.buzzRelayUrl);
    this.timer = setTimeout(
      () => this.fail("Buzz relay timed out"),
      SYNC_TIMEOUT_MS,
    );
    this.ws.onerror = () => this.fail("Can't reach the Buzz relay");
    this.ws.onclose = () => this.fail("Buzz relay closed the connection");
    this.ws.onmessage = (message) => this.message(String(message.data));
  }

  close() {
    this.done = true;
    clearTimeout(this.timer);
    clearTimeout(this.idle);
    clearTimeout(this.probe?.deadline);
    try {
      this.ws.close();
    } catch {}
  }

  private fail(message: string) {
    if (this.done) return;
    this.close();
    this.on.onFail(message);
  }

  private req(id: string, filters: Filter[]) {
    this.ws.send(JSON.stringify(["REQ", id, ...filters]));
  }

  /** Live after sync: (re)arm the idle timer; any frame pushes it back. */
  private armIdle() {
    if (!this.keepOpen || !this.synced || this.done) return;
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.sendProbe(), IDLE_PROBE_MS);
  }

  /** A cheap REQ the relay must answer with EOSE: newest profile from now on. */
  private sendProbe() {
    if (this.done || this.probe) return;
    const id = `probe-${++this.probeSeq}`;
    this.probe = {
      id,
      deadline: setTimeout(
        () => this.fail("Buzz relay stopped responding"),
        PROBE_TIMEOUT_MS,
      ),
    };
    try {
      this.req(id, [
        { kinds: [0], limit: 1, since: Math.floor(Date.now() / 1000) },
      ]);
    } catch {
      this.fail("Buzz relay stopped responding");
    }
  }

  private message(raw: string) {
    if (this.done) return;
    this.armIdle();
    let msg: unknown[];
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    switch (msg[0]) {
      case "AUTH":
        // Only the first sign-in; a repeat challenge is answered the same way.
        Promise.resolve()
          .then(() => this.sign(String(msg[1])))
          .then(
            (auth) => this.ws.send(JSON.stringify(["AUTH", auth])),
            (err) =>
              this.fail(err instanceof Error ? err.message : String(err)),
          );
        break;
      case "OK":
        if (msg[2] !== true) {
          this.fail(`Buzz relay refused auth: ${String(msg[3])}`);
        } else if (!this.subs.has("hive")) {
          this.subs.set("hive", { page: 0, counts: new Map() });
          this.req("hive", this.filters);
        }
        break;
      case "EVENT": {
        const sub = this.subs.get(String(msg[1]));
        const event = msg[2] as NostrEvent;
        if (sub && event && typeof event === "object") {
          // Count what the relay sent, so a dropped bad event can't end
          // paging early.
          const c = sub.counts.get(event.kind) ?? { n: 0, oldest: Infinity };
          c.n++;
          c.oldest = Math.min(c.oldest, event.created_at);
          sub.counts.set(event.kind, c);
        }
        if (verifyEvent(event)) this.on.onEvents([event]);
        break;
      }
      case "EOSE":
        this.eose(String(msg[1]));
        break;
      case "CLOSED":
        this.fail(`Buzz relay closed the query: ${String(msg[2])}`);
        break;
    }
  }

  private eose(id: string) {
    if (this.probe?.id === id) {
      // The socket is alive: drop the probe sub and wait for the next lull.
      clearTimeout(this.probe.deadline);
      this.probe = undefined;
      this.ws.send(JSON.stringify(["CLOSE", id]));
      return;
    }
    const sub = this.subs.get(id);
    if (!sub) return;
    if (id === "hive") {
      // Live: the main REQ stays open. Its per-kind counts are done with.
      for (const [kind, c] of sub.counts) {
        if (c.n >= RELAY_CAP) this.page(kind, c.oldest, 1);
      }
      // Backfill done; whatever arrives on "hive" from now on is live.
      sub.counts = new Map();
    } else {
      this.ws.send(JSON.stringify(["CLOSE", id]));
      this.subs.delete(id);
      const c = sub.kind === undefined ? undefined : sub.counts.get(sub.kind);
      if (
        sub.kind !== undefined &&
        c &&
        c.n >= RELAY_CAP &&
        sub.page < MAX_PAGES - 1
      ) {
        this.page(sub.kind, c.oldest, sub.page + 1);
      }
    }
    const paging = [...this.subs.keys()].some((k) => k !== "hive");
    if (!paging && !this.synced) {
      this.synced = true;
      clearTimeout(this.timer);
      this.on.onSynced();
      if (!this.keepOpen) this.close();
      else this.armIdle();
    }
  }

  /** One more page of `kind`, back from `until` (inclusive; dedupe repeats). */
  private page(kind: number, until: number, page: number) {
    const base = this.filters.find((f) => f.kinds?.[0] === kind);
    const id = `page-${++this.pageSeq}`;
    this.subs.set(id, { kind, page, counts: new Map() });
    this.req(id, [{ ...base, kinds: [kind], until }]);
  }
}

/**
 * The Buzz relay as a hive source. Live by default; falls back to Poll when
 * Live keeps dropping, and tries Live again after a cool-down.
 */
export class BuzzRelaySource implements HiveSource {
  private sink?: HiveSink;
  private conn?: RelayConn;
  private timer?: ReturnType<typeof setTimeout>;
  private mode: SourceMode = "live";
  private attempt = 0;
  private drops: number[] = [];
  private liveRetryAt = 0;
  private stopped = false;

  constructor(
    private env: RelayEnv,
    private opts: {
      sign?: AuthSigner;
      now?: () => number;
      random?: () => number;
    } = {},
  ) {}

  private now() {
    return (this.opts.now ?? Date.now)();
  }

  start(sink: HiveSink) {
    this.sink = sink;
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.conn?.close();
  }

  private connect() {
    if (this.stopped || !this.sink) return;
    const sink = this.sink;
    const live = this.mode === "live";
    this.conn = new RelayConn(
      this.env,
      syncFilters(sink),
      live,
      this.opts.sign ?? ((challenge) => signAuthEvent(this.env, challenge)),
      {
        onEvents: (events) => sink.add(events),
        onSynced: () => {
          this.attempt = 0;
          sink.status({ mode: this.mode, ok: true });
          if (!live) this.schedule(POLL_MS);
        },
        onFail: (message) => this.failed(message),
      },
    );
  }

  private failed(message: string) {
    if (this.stopped || !this.sink) return;
    const now = this.now();
    if (this.mode === "live") {
      this.drops = [...this.drops.filter((t) => now - t < DROP_WINDOW_MS), now];
      if (this.drops.length >= DROP_LIMIT) {
        this.mode = "poll";
        this.drops = [];
        this.liveRetryAt = now + LIVE_RETRY_MS;
      }
    }
    this.sink.status({
      mode: this.mode,
      ok: false,
      error: failureText(message),
    });
    const wait = Math.max(
      backoffMs(this.attempt++, this.opts.random),
      retryAfterMs(message) ?? 0,
    );
    this.schedule(this.mode === "poll" ? Math.max(wait, POLL_MS) : wait);
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.mode === "poll" && this.now() >= this.liveRetryAt) {
        this.mode = "live";
      }
      this.connect();
    }, ms);
    // Never keep the process alive just to reconnect.
    (this.timer as { unref?: () => void }).unref?.();
  }
}
