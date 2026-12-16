import { describe, expect, it } from "vitest";
import { userIdFromParams, usersQuery, usersTabFromParams } from "./url";

const p = (q: string) => new URLSearchParams(q);

describe("/admin/users URL", () => {
  it("reads ?tab=roles and ignores anything else", () => {
    expect(usersTabFromParams(p("tab=roles"))).toBe("roles");
    expect(usersTabFromParams(p("tab=users"))).toBe("users");
    expect(usersTabFromParams(p("tab=%3Cscript%3E"))).toBe("users");
    expect(usersTabFromParams(p(""))).toBe("users");
  });

  it("reads ?user= as a positive whole number only", () => {
    expect(userIdFromParams(p("user=12"))).toBe(12);
    for (const bad of ["", "0", "-3", "1.5", "abc", "12abc", "99999999999999"]) expect(userIdFromParams(p(`user=${bad}`)), bad).toBeNull();
    expect(userIdFromParams(p(""))).toBeNull();
  });

  it("writes the shortest query for a tab and a drawer", () => {
    expect(usersQuery("users", null)).toBe("");
    expect(usersQuery("users", 7)).toBe("user=7");
    expect(usersQuery("roles", null)).toBe("tab=roles");
    // A person's drawer belongs to the users tab.
    expect(usersQuery("roles", 7)).toBe("tab=roles");
  });
});
