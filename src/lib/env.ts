import "server-only";

import { checkEnv } from "@rtorcato/js-common/env";
import { z } from "zod";
import { type Community, readCommunities } from "./communities";
import { mergeConfig, readSavedConfig } from "./config-store";

// Credentials are read on the server only. The `server-only` import makes the
// build fail if a client component ever pulls this module in.
export type ServerEnv = {
  // Optional: only the GitHub-backed views need it, and they show their
  // "source down" state when it is missing.
  githubToken?: string;
  buzzRelayUrl: string;
  buzzPrivateKey: string;
  // NIP-OA owner attestation. The relay only lets a non-member identity
  // authenticate when its AUTH event carries this tag.
  buzzAuthTag?: string;
  // Only profiles this owner attested count as agents. Defaults to the owner
  // named in BUZZ_AUTH_TAG. The first key of BUZZ_OWNER_PUBKEY.
  buzzOwnerPubkey?: string;
  // Every BUZZ_OWNER_PUBKEY key (a comma list), each allowed to sign in (#40).
  buzzOwnerPubkeys: string[];
};

// Empty strings count as unset, as they always have here.
const EnvSchema = z.object({
  GITHUB_TOKEN: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  BUZZ_RELAY_URL: z.string().min(1),
  BUZZ_PRIVATE_KEY: z.string().min(1),
  // Checked here so a bad tag fails at startup, not on the first query.
  BUZZ_AUTH_TAG: z
    .string()
    .optional()
    .transform((v) => v || undefined)
    .refine((v) => v === undefined || isAuthTag(v), {
      message:
        'must be a JSON tag like ["auth","<owner hex>","<conditions>","<sig>"]',
    }),
  BUZZ_OWNER_PUBKEY: z
    .string()
    .optional()
    .transform((v) => v || undefined),
});

/**
 * The env for one community (#74): `communityId`, or the first configured one.
 * With no COMMUNITIES list, the single implicit community from BUZZ_* env, so
 * an install that never set one reads exactly as before.
 */
export function readServerEnv(
  source: Record<string, string | undefined> = process.env,
  saved = readSavedConfig(),
  communityId?: string,
): ServerEnv {
  const list = readCommunities(source, saved);
  if (list.length) {
    const c = communityId ? list.find((x) => x.id === communityId) : list[0];
    if (!c) throw new Error(`Unknown community "${communityId}"`);
    return communityEnv(c, source);
  }
  if (communityId) throw new Error(`Unknown community "${communityId}"`);
  const env = checkEnv(EnvSchema, mergeConfig(source, saved));
  const owners = (env.BUZZ_OWNER_PUBKEY || tagOwner(env.BUZZ_AUTH_TAG) || "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((k) => k.toLowerCase());
  return {
    githubToken: env.GITHUB_TOKEN,
    buzzRelayUrl: env.BUZZ_RELAY_URL,
    buzzPrivateKey: env.BUZZ_PRIVATE_KEY,
    buzzAuthTag: env.BUZZ_AUTH_TAG,
    buzzOwnerPubkey: owners[0],
    buzzOwnerPubkeys: owners,
  };
}

function communityEnv(
  c: Community,
  source: Record<string, string | undefined>,
): ServerEnv {
  const owners = (
    c.ownerPubkeys.length
      ? c.ownerPubkeys
      : [tagOwner(c.authTag)].filter((o): o is string => Boolean(o))
  ).map((k) => k.toLowerCase());
  if (c.authTag && !isAuthTag(c.authTag)) {
    throw new Error(`Community "${c.id}": bad authTag`);
  }
  return {
    githubToken: source.GITHUB_TOKEN || undefined,
    buzzRelayUrl: c.relayUrl,
    buzzPrivateKey: c.privateKey,
    buzzAuthTag: c.authTag,
    buzzOwnerPubkey: owners[0],
    buzzOwnerPubkeys: owners,
  };
}

function isAuthTag(raw: string): boolean {
  try {
    const tag: unknown = JSON.parse(raw);
    return (
      Array.isArray(tag) &&
      tag[0] === "auth" &&
      tag.length === 4 &&
      tag.every((t) => typeof t === "string")
    );
  } catch {
    return false;
  }
}

function tagOwner(authTag?: string): string | undefined {
  try {
    const owner = JSON.parse(authTag ?? "")[1];
    return typeof owner === "string" ? owner : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Where the header's Open in Buzz button goes (BUZZ_WEB_URL), or null to hide
 * it. Only http(s) URLs count, so a typo can't become a javascript: link.
 */
export function buzzWebUrl(
  source: Record<string, string | undefined> = process.env,
): string | null {
  const raw = source.BUZZ_WEB_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}
