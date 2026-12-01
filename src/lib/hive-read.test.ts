import { afterEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./env", () => ({
  readServerEnv: () => {
    throw new Error("no relay read expected");
  },
}));

const { readHive } = await import("./hive");
const { setHiveStore } = await import("./hive-store");
type Store = Parameters<typeof setHiveStore>[0];

const hive = { agents: [], feed: [], hourly: [], channels: {} };
const fakeStore = (state: "live" | "reconnecting" | "down") =>
  ({
    whenSettled: async () => {},
    getStatus: () => ({ state, mode: "live" }),
    hive: () => hive,
    stop: () => {},
  }) as unknown as Store;

afterEach(() => setHiveStore(undefined));

// #218: the alerts pass reads the store, never the relay, and gets null
// unless the store is current: old presence would make an agent look silent.
it("returns the store's hive only while it is live", async () => {
  setHiveStore(fakeStore("live"));
  expect(await readHive()).toBe(hive);
  setHiveStore(fakeStore("reconnecting"));
  expect(await readHive()).toBeNull();
});
