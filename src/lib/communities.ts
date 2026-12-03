import "server-only";

import { z } from "zod";

// Communities (#74): one entry per Buzz community the dashboard watches. The
// list lives in config.json under COMMUNITIES as one JSON string, so the flat
// saved-config file and its 0600 mode stay as they are. Secrets (the private
// key and auth tag) stay in that file; Postgres only holds the non-secret
// `communities` registry. No COMMUNITIES means one implicit community built
// from BUZZ_RELAY_URL and the other BUZZ_* env vars, as before.

/** Same rule as projects.slug and the `communities_id_ck` check. */
export const COMMUNITY_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;

const hex64 = z.string().regex(/^[0-9a-fA-F]{64}$/);

const CommunitySchema = z.object({
  /** Stable slug; becomes `hive` on every history row. Never renamed. */
  id: z.string().regex(COMMUNITY_ID),
  label: z.string().min(1).max(80),
  relayUrl: z.string().regex(/^wss?:\/\//),
  privateKey: hex64,
  authTag: z.string().optional(),
  ownerPubkeys: z.array(hex64).default([]),
  githubOwners: z.array(z.string().min(1)).default([]),
});

export type Community = z.infer<typeof CommunitySchema>;

export const COMMUNITIES_KEY = "COMMUNITIES";

/**
 * The first label of the relay's host as a slug, the rule migration 0008 uses
 * for old rows: wss://matrixdigital.communities.buzz.xyz -> "matrixdigital".
 * Null for a URL that isn't ws(s).
 */
export function communitySlug(relayUrl: string | undefined): string | null {
  let url: URL;
  try {
    url = new URL(relayUrl ?? "");
  } catch {
    return null;
  }
  if (url.protocol !== "wss:" && url.protocol !== "ws:") return null;
  const label = url.hostname
    .split(".")[0]
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return label || "default";
}

/** The relay URL as the `communities` table stores it, or null. */
export function normalizeRelay(relayUrl: string | undefined): string | null {
  return communitySlug(relayUrl) ? new URL(relayUrl as string).href : null;
}

/**
 * The configured list, or [] when there is none or it is malformed. Ids must
 * be unique; a bad entry makes the whole list invalid, so a typo can't
 * silently drop one community.
 */
export function parseCommunities(raw: string | undefined): Community[] {
  if (!raw) return [];
  try {
    const list = z.array(CommunitySchema).parse(JSON.parse(raw));
    return new Set(list.map((c) => c.id)).size === list.length ? list : [];
  } catch {
    return [];
  }
}

export function readCommunities(
  source: Record<string, string | undefined> = process.env,
  saved: Record<string, string> = {},
): Community[] {
  return parseCommunities(source[COMMUNITIES_KEY] || saved[COMMUNITIES_KEY]);
}
