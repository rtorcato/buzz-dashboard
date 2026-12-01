import "server-only";

import type { HiveStore, StoreStatus } from "./hive-store";

// #218: the browser's live feed. A small `changed` ping, debounced, whenever
// the hive store's data or status changes; the header then refreshes the
// page. No hive data goes over this stream.

export const DEBOUNCE_MS = 2_000;
export const HEARTBEAT_MS = 25_000;

type Ping = Pick<StoreStatus, "state" | "mode">;
const ping = (s: StoreStatus): Ping => ({ state: s.state, mode: s.mode });

/** An SSE body for one browser tab; ends when `signal` aborts. */
export function hiveEventStream(
  store: Pick<HiveStore, "subscribe" | "getStatus">,
  signal: AbortSignal,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let cleanup = () => {};
  return new ReadableStream({
    start(controller) {
      let closed = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const write = (chunk: string) => {
        if (!closed) controller.enqueue(encoder.encode(chunk));
      };
      const send = (event: string, data: unknown) =>
        write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      send("status", ping(store.getStatus()));
      const unsubscribe = store.subscribe(() => {
        timer ??= setTimeout(() => {
          timer = undefined;
          send("changed", ping(store.getStatus()));
        }, DEBOUNCE_MS);
      });
      // Keeps proxies from closing an idle stream.
      const heartbeat = setInterval(() => write(": ping\n\n"), HEARTBEAT_MS);
      cleanup = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearTimeout(timer);
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {}
      };
      if (signal.aborted) cleanup();
      else signal.addEventListener("abort", () => cleanup(), { once: true });
    },
    cancel() {
      cleanup();
    },
  });
}
