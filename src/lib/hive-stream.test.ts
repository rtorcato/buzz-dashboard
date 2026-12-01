import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { DEBOUNCE_MS, hiveEventStream } = await import("./hive-stream");

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function fakeStore() {
  const listeners = new Set<() => void>();
  return {
    state: "live" as const,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getStatus() {
      return {
        state: this.state,
        mode: "live" as const,
        since: 0,
        lastEventAt: null,
        syncedAt: null,
      };
    },
    change() {
      for (const l of listeners) l();
    },
    listeners,
  };
}

it("sends the status, then one debounced changed ping per burst", async () => {
  const store = fakeStore();
  const abort = new AbortController();
  const reader = hiveEventStream(store, abort.signal).getReader();
  const text = new TextDecoder();
  const next = async () => text.decode((await reader.read()).value);

  expect(await next()).toBe(
    'event: status\ndata: {"state":"live","mode":"live"}\n\n',
  );
  store.change();
  store.change();
  store.change();
  vi.advanceTimersByTime(DEBOUNCE_MS - 1);
  const pending = next();
  vi.advanceTimersByTime(1);
  expect(await pending).toBe(
    'event: changed\ndata: {"state":"live","mode":"live"}\n\n',
  );

  // Closing the tab unsubscribes and ends the stream.
  abort.abort();
  expect(store.listeners.size).toBe(0);
  expect((await reader.read()).done).toBe(true);
});
