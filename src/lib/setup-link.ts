// The installer (#212) opens /setup?token=… so nobody has to read the logs.
// Pure helpers, safe in the browser bundle (no node:crypto).

const TOKEN = /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/;

/** The setup token from a `?token=` query, or null if absent or malformed. */
export function tokenFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get("token");
  const token = raw?.trim().toUpperCase() ?? "";
  return TOKEN.test(token) ? token : null;
}

/** The same query with `token` removed, as `?…` or "". */
export function searchWithoutToken(search: string): string {
  const params = new URLSearchParams(search);
  params.delete("token");
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

/**
 * Unlock on load only when the browser says the user opened the link
 * directly (`Sec-Fetch-Site: none`: the address bar, a bookmark, or the
 * installer's `open`). A link from another site only fills the field, so a
 * stranger's page can't burn the token's five tries.
 */
export function autoUnlockAllowed(secFetchSite: string | null): boolean {
  return secFetchSite === "none";
}
