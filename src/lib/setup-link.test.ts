import { describe, expect, it } from "vitest";
import {
  autoUnlockAllowed,
  searchWithoutToken,
  tokenFromSearch,
} from "./setup-link";

describe("tokenFromSearch", () => {
  it("reads a well-formed token and normalises case", () => {
    expect(tokenFromSearch("?token=7a2e-a1b2-c3d4-0b3f")).toBe(
      "7A2E-A1B2-C3D4-0B3F",
    );
  });
  it("ignores a missing or malformed token", () => {
    expect(tokenFromSearch("")).toBeNull();
    expect(tokenFromSearch("?token=")).toBeNull();
    expect(tokenFromSearch("?token=abc")).toBeNull();
    expect(tokenFromSearch("?token=ZZZZ-0000-0000-0000")).toBeNull();
    expect(tokenFromSearch("?token=<script>")).toBeNull();
  });
});

describe("searchWithoutToken", () => {
  it("drops only the token", () => {
    expect(searchWithoutToken("?token=AAAA-BBBB-CCCC-DDDD")).toBe("");
    expect(searchWithoutToken("?a=1&token=x&b=2")).toBe("?a=1&b=2");
    expect(searchWithoutToken("")).toBe("");
  });
});

describe("autoUnlockAllowed", () => {
  it("only for a link the user opened directly", () => {
    expect(autoUnlockAllowed("none")).toBe(true);
    expect(autoUnlockAllowed("cross-site")).toBe(false);
    expect(autoUnlockAllowed("same-site")).toBe(false);
    expect(autoUnlockAllowed("same-origin")).toBe(false);
    expect(autoUnlockAllowed(null)).toBe(false);
  });
});
