/*
 * /admin/users reads two things from its URL (A13): `?user=<staff id>` opens that person's drawer (the audit page, the
 * security alerts and the people named in the log link there) and `?tab=roles` opens the roles tab. A malformed value is
 * ignored, never sent to the API.
 */
export type UsersTab = "users" | "roles";

type ParamsLike = { get(name: string): string | null };

export function usersTabFromParams(params: ParamsLike): UsersTab {
  return params.get("tab") === "roles" ? "roles" : "users";
}

/** The staff id of `?user=`: a positive whole number, else null. */
export function userIdFromParams(params: ParamsLike): number | null {
  const raw = params.get("user");
  if (raw === null || !/^[1-9][0-9]{0,9}$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

/** The query string for a tab and a drawer (the users tab with no drawer is the bare path). */
export function usersQuery(tab: UsersTab, userId: number | null): string {
  const params = new URLSearchParams();
  if (tab === "roles") params.set("tab", "roles");
  if (userId !== null && tab === "users") params.set("user", String(userId));
  return params.toString();
}
