import "server-only";

import { avatarSrc, buildHive, dayStarts, type Hive } from "./hive";
import type {
  HiveSink,
  HiveSource,
  SourceMode,
  SourceStatus,
} from "./hive-source";
import type { NostrEvent } from "./relay";

// #218: one process-wide copy of the hive's week, fed by a source adapter.
// Pages, the alerts pass and ingest read from here, so the number of open tabs
// never changes how often the relay is asked.

export type StoreState = "live" | "reconnecting" | "down";

export type StoreStatus = {
  state: StoreState;
  mode: SourceMode;
  /** When the current state began (ms). */
  since: number;
  /** When the newest change arrived (ms), or null before the first. */
  lastEventAt: number | null;
  /** When the store last matched the relay (ms), or null before the first sync. */
  syncedAt: number | null;
  /** Why it isn't live, worded for the page. */
  error?: string;
};

/** A stored event is replaced only by a newer one (replaceable kinds). */
const newer = (old: NostrEvent | undefined, e: NostrEvent) =>
  !old || old.created_at < e.created_at;

const PRUNE_MS = 60 * 60_000;
/** How long a page waits for the first sync before rendering an error. */
export const FIRST_LOAD_WAIT_MS = 15_000;

export class HiveStore implements HiveSink {
  private profiles = new Map<string, NostrEvent>();
  private channels = new Map<string, NostrEvent>();
  private archives = new Map<string, NostrEvent>();
  private messages = new Map<string, NostrEvent>();
  private version = 0;
  private memo?: { key: string; hive: Hive };
  private listeners = new Set<() => void>();
  private loaded = false;
  private settled = false;
  private waiters: (() => void)[] = [];
  private pruneTimer?: ReturnType<typeof setInterval>;
  private lastPruneDay = 0;
  private current: StoreStatus;

  constructor(
    private owner: string,
    private relayUrl: string,
    private source: HiveSource,
    private clock: () => number = Date.now,
  ) {
    this.current = {
      state: "reconnecting",
      mode: "live",
      since: clock(),
      lastEventAt: null,
      syncedAt: null,
    };
  }

  start() {
    this.source.start(this);
    this.pruneTimer = setInterval(() => this.prune(), PRUNE_MS);
    (this.pruneTimer as { unref?: () => void }).unref?.();
  }

  stop() {
    clearInterval(this.pruneTimer);
    this.source.stop();
  }

  // HiveSink

  windowStart() {
    return dayStarts(new Date(this.clock()))[0];
  }

  newest(kind: number): number | undefined {
    const pool =
      kind === 0
        ? this.profiles
        : kind === 39000
          ? this.channels
          : kind === 13535
            ? this.archives
            : kind === 9
              ? this.messages
              : undefined;
    if (!pool?.size) return undefined;
    let max = 0;
    for (const e of pool.values()) max = Math.max(max, e.created_at);
    return max;
  }

  add(events: NostrEvent[]) {
    const start = this.windowStart();
    let changed = false;
    for (const e of events) {
      if (e.kind === 0) {
        if (newer(this.profiles.get(e.pubkey), e)) {
          this.profiles.set(e.pubkey, e);
          changed = true;
        }
      } else if (e.kind === 39000) {
        const d = e.tags.find((t) => t[0] === "d")?.[1];
        if (d && newer(this.channels.get(d), e)) {
          this.channels.set(d, e);
          changed = true;
        }
      } else if (e.kind === 13535) {
        if (newer(this.archives.get(e.pubkey), e)) {
          this.archives.set(e.pubkey, e);
          changed = true;
        }
      } else if (
        e.kind === 9 &&
        e.created_at >= start &&
        !this.messages.has(e.id)
      ) {
        this.messages.set(e.id, e);
        changed = true;
      }
    }
    if (changed) {
      this.version++;
      this.current = { ...this.current, lastEventAt: this.clock() };
      this.emit();
    }
  }

  status(s: SourceStatus) {
    const now = this.clock();
    const prev = this.current;
    if (s.ok) {
      this.loaded = true;
      this.current = {
        ...prev,
        state: "live",
        mode: s.mode,
        since: prev.state === "live" ? prev.since : now,
        syncedAt: now,
        error: undefined,
      };
    } else {
      // Live data stops being current the moment the stream drops.
      const syncedAt =
        prev.state === "live" && prev.mode === "live" ? now : prev.syncedAt;
      const state: StoreState = this.loaded ? "reconnecting" : "down";
      this.current = {
        ...prev,
        state,
        mode: s.mode,
        since: prev.state === state ? prev.since : now,
        syncedAt,
        error: s.error,
      };
    }
    this.settle();
    this.emit();
  }

  // Readers

  getStatus(): StoreStatus {
    return this.current;
  }

  /** When the shown data was last known current (ms), or null. */
  freshAt(): number | null {
    const s = this.current;
    if (s.state === "live" && s.mode === "live") return this.clock();
    return s.syncedAt;
  }

  /** The week as a Hive, or null before the first sync. Memoised per change. */
  hive(now = new Date(this.clock())): Hive | null {
    if (!this.loaded) return null;
    const days = dayStarts(now);
    const key = `${this.version}:${days[days.length - 1]}`;
    if (this.memo?.key === key) return this.memo.hive;
    if (days[0] !== this.lastPruneDay) this.prune(now);
    const hive = buildHive(
      [
        ...this.profiles.values(),
        ...this.channels.values(),
        ...this.archives.values(),
        ...this.messages.values(),
      ],
      now,
      this.owner,
    );
    for (const a of hive.agents) {
      a.picture = avatarSrc(a.picture, a.pubkeys[0], this.relayUrl);
    }
    this.memo = { key, hive };
    return hive;
  }

  /** Drops messages older than the 7-day window. */
  prune(now = new Date(this.clock())) {
    const start = dayStarts(now)[0];
    this.lastPruneDay = start;
    let removed = false;
    for (const [id, e] of this.messages) {
      if (e.created_at < start) {
        this.messages.delete(id);
        removed = true;
      }
    }
    if (removed) {
      this.version++;
      this.emit();
    }
  }

  /** Resolves once the first sync succeeds or fails, or after `timeoutMs`. */
  whenSettled(timeoutMs = FIRST_LOAD_WAIT_MS): Promise<void> {
    if (this.settled) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  /** Called on every change of data or status. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private settle() {
    if (this.settled) return;
    this.settled = true;
    for (const w of this.waiters.splice(0)) w();
  }

  private emit() {
    for (const l of this.listeners) {
      try {
        l();
      } catch (err) {
        console.error("Hive store listener:", err);
      }
    }
  }
}

// One store per process. On globalThis so Next's separate module graphs
// (instrumentation, route handlers, pages) and dev reloads share it.
const KEY = Symbol.for("buzz-dashboard.hive-store");
type Holder = { [KEY]?: HiveStore };

export function getHiveStore(): HiveStore | undefined {
  return (globalThis as Holder)[KEY];
}

export function setHiveStore(store: HiveStore | undefined) {
  const holder = globalThis as Holder;
  holder[KEY]?.stop();
  holder[KEY] = store;
}
