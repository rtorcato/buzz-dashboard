import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { communitySlug, normalizeRelay, parseCommunities } = await import(
  "./communities"
);
const { readServerEnv } = await import("./env");

const KEY = "a".repeat(64);
const OWNER = "b".repeat(64);
const entry = (id: string, relayUrl = `wss://${id}.example/`) => ({
  id,
  label: id.toUpperCase(),
  relayUrl,
  privateKey: KEY,
  ownerPubkeys: [OWNER],
});

describe("communitySlug (#74)", () => {
  it("is the first host label, the rule migration 0008 uses", () => {
    expect(communitySlug("wss://matrixdigital.communities.buzz.xyz/")).toBe(
      "matrixdigital",
    );
    expect(communitySlug("ws://Relay_One.example:8080")).toBe("relay-one");
  });
  it("is null for a non-websocket URL", () => {
    expect(communitySlug("https://relay.example")).toBeNull();
    expect(communitySlug(undefined)).toBeNull();
    expect(communitySlug("nope")).toBeNull();
  });
  it("normalizes the relay as the communities table stores it", () => {
    expect(normalizeRelay("wss://relay.example")).toBe("wss://relay.example/");
    expect(normalizeRelay("https://relay.example")).toBeNull();
  });
});

describe("parseCommunities", () => {
  it("reads a valid list", () => {
    const list = parseCommunities(
      JSON.stringify([entry("acme"), entry("hobby")]),
    );
    expect(list.map((c) => c.id)).toEqual(["acme", "hobby"]);
    expect(list[0].githubOwners).toEqual([]);
  });
  it("is empty for nothing, bad JSON, a bad id or duplicate ids", () => {
    expect(parseCommunities(undefined)).toEqual([]);
    expect(parseCommunities("{")).toEqual([]);
    expect(parseCommunities(JSON.stringify([entry("Bad Id")]))).toEqual([]);
    expect(
      parseCommunities(JSON.stringify([entry("acme"), entry("acme")])),
    ).toEqual([]);
  });
});

describe("readServerEnv with communities", () => {
  const saved = {
    COMMUNITIES: JSON.stringify([entry("acme"), entry("hobby")]),
  };
  it("defaults to the first community and reads others by id", () => {
    expect(readServerEnv({}, saved).buzzRelayUrl).toBe("wss://acme.example/");
    const hobby = readServerEnv({ GITHUB_TOKEN: "t" }, saved, "hobby");
    expect(hobby.buzzRelayUrl).toBe("wss://hobby.example/");
    expect(hobby.buzzOwnerPubkeys).toEqual([OWNER]);
    expect(hobby.githubToken).toBe("t");
  });
  it("rejects an unknown community", () => {
    expect(() => readServerEnv({}, saved, "nope")).toThrow(/Unknown community/);
  });
  it("is unchanged without a list: one implicit community from env", () => {
    const env = {
      BUZZ_RELAY_URL: "wss://relay.example",
      BUZZ_PRIVATE_KEY: KEY,
      BUZZ_OWNER_PUBKEY: OWNER,
    };
    expect(readServerEnv(env, {}).buzzRelayUrl).toBe("wss://relay.example");
    expect(() => readServerEnv(env, {}, "acme")).toThrow(/Unknown community/);
  });
});

describe("migration 0008_communities", () => {
  const up = readFileSync("drizzle/0008_communities.sql", "utf8");
  const down = readFileSync(
    "drizzle/rollback/0008_communities_down.sql",
    "utf8",
  );
  const TABLES = [
    "events",
    "cost_points",
    "agent_events",
    "needs_you_log",
    "settings",
    "projects",
    "project_repos",
    "channel_assignments",
    "project_agents",
    "registry_revisions",
    "ingest_tokens",
  ];
  it("drops the default, adds the FK and backfills every table", () => {
    for (const t of TABLES) {
      expect(up).toContain(
        `ALTER TABLE "${t}" ALTER COLUMN "hive" DROP DEFAULT`,
      );
      expect(up).toContain(
        `ALTER TABLE "${t}" ADD CONSTRAINT "${t}_hive_communities_id_fk"`,
      );
      expect(up).toContain(`UPDATE "${t}" t SET "hive" = m.id`);
      expect(down).toContain(`DELETE FROM ${t} WHERE hive NOT IN`);
    }
  });
  it("backfills before it makes hive NOT NULL, and leaves no placeholders", () => {
    expect(up.indexOf('CREATE TEMP TABLE "hive_map"')).toBeLessThan(
      up.indexOf('ALTER TABLE "events" ALTER COLUMN "hive" SET NOT NULL'),
    );
    expect(up).not.toContain("<constraint_name>");
    expect(up).toContain("RAISE EXCEPTION");
  });
  it("rolls back in one transaction", () => {
    expect(down).toMatch(/^BEGIN;$/m);
    expect(down).toMatch(/^COMMIT;$/m);
    expect(down).toContain("DROP TABLE communities;");
  });
});
