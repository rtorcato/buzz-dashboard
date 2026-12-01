import { ensureHiveStore } from "@/lib/hive";
import { hiveEventStream } from "@/lib/hive-stream";
import { sampleMode } from "@/lib/sample-data";

// GET /api/hive/stream (#218): server-sent `changed` pings when the hive
// store changes. Behind the same sign-in gate as every view (proxy.ts).
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  if (sampleMode()) {
    return new Response(null, {
      status: 204,
      headers: { "cache-control": "no-store" },
    });
  }
  let store: ReturnType<typeof ensureHiveStore>;
  try {
    store = ensureHiveStore();
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "relay not configured" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
  return new Response(hiveEventStream(store, request.signal), {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
      // Nginx-style proxies buffer otherwise.
      "x-accel-buffering": "no",
    },
  });
}
