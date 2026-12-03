import type { StatusFeed } from "./status-feed";

// Host and config drift per agent (#86), from one feed per host. Pure: the
// Agents view reads the result once its design is signed off.

export type DriftKind = "prompt" | "model" | "multi-host";

export type AgentHost = {
  host: string;
  state: "running" | "stopped" | "unknown";
  model: string | null;
  promptHash: string | null;
};

export type AgentDrift = {
  pubkey: string;
  hosts: AgentHost[];
  kinds: DriftKind[];
};

/** Agents seen on more than one host that differ or run on two at once. */
export function detectDrift(feeds: StatusFeed[]): AgentDrift[] {
  const byAgent = new Map<string, AgentHost[]>();
  for (const feed of feeds) {
    if (!feed.host) continue;
    for (const [pubkey, r] of Object.entries(feed.runtime)) {
      const list = byAgent.get(pubkey) ?? [];
      list.push({
        host: feed.host,
        state: r.state,
        model: r.config?.model ?? r.model,
        promptHash: r.config?.promptHash ?? null,
      });
      byAgent.set(pubkey, list);
    }
  }
  const out: AgentDrift[] = [];
  for (const [pubkey, hosts] of byAgent) {
    if (hosts.length < 2) continue;
    const kinds: DriftKind[] = [];
    if (differs(hosts.map((h) => h.promptHash))) kinds.push("prompt");
    if (differs(hosts.map((h) => h.model))) kinds.push("model");
    if (hosts.filter((h) => h.state === "running").length > 1) {
      kinds.push("multi-host");
    }
    if (kinds.length) out.push({ pubkey, hosts, kinds });
  }
  return out;
}

/** Two or more distinct reported values; unreported (null) ones don't count. */
function differs(values: (string | null)[]) {
  return new Set(values.filter((v) => v !== null)).size > 1;
}
