import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminAuthEvent } from "./client";
import { loginUrl, sessionEndReason, useAdminSessionGate } from "./session";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/audit",
  useRouter: () => ({ push: vi.fn(), replace, refresh: vi.fn(), prefetch: vi.fn() }),
}));

const handler = vi.hoisted(() => ({ current: null as ((event: AdminAuthEvent) => void) | null }));
vi.mock("./client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./client")>()),
  setAdminAuthHandler: (fn: (event: AdminAuthEvent) => void) => {
    handler.current = fn;
    return () => undefined;
  },
}));

const me = {
  id: 1,
  name: "Dima",
  email: "dima@example.test",
  locale: "en",
  roles: ["system_admin"],
  permissions: ["audit.view"],
  two_factor_enabled: true,
  two_factor_setup_required: false,
};
const api = vi.hoisted(() => ({ fetchMe: vi.fn() }));
vi.mock("./endpoints", async (importOriginal) => ({ ...(await importOriginal<typeof import("./endpoints")>()), ...api }));

function Gate({ children }: { children?: ReactNode }) {
  const gate = useAdminSessionGate();
  return <div>{gate.state}{children}</div>;
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Gate />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  replace.mockReset();
  handler.current = null;
  api.fetchMe.mockReset();
  api.fetchMe.mockResolvedValue(me);
  window.history.replaceState(null, "", "/admin/audit?subject_type=booking&subject_id=41");
});

describe("why the sign-in page is shown (P6-A45)", () => {
  it("maps SESSION_REVOKED to 'revoked' whether or not the page had a session, and an idle timeout to 'expired'", () => {
    expect(sessionEndReason("SESSION_REVOKED", true)).toBe("revoked");
    expect(sessionEndReason("SESSION_REVOKED", false)).toBe("revoked");
    expect(sessionEndReason("SESSION_EXPIRED", false)).toBe("expired");
    expect(sessionEndReason("UNAUTHENTICATED", true)).toBe("expired");
    expect(sessionEndReason("UNAUTHENTICATED", false)).toBeUndefined();
  });

  it("puts the reason in the sign-in URL", () => {
    expect(loginUrl("/admin/audit", "revoked")).toBe("/admin/login?next=%2Fadmin%2Faudit&reason=revoked");
    expect(loginUrl(null, "revoked")).toBe("/admin/login?reason=revoked");
  });

  it("sends a 401 SESSION_REVOKED to the sign-in page with reason=revoked, keeping the page to come back to", async () => {
    mount();
    await screen.findByText(/ready/);
    act(() => handler.current!({ type: "unauthenticated", code: "SESSION_REVOKED" }));
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(replace).toHaveBeenCalledWith("/admin/login?next=%2Fadmin%2Faudit%3Fsubject_type%3Dbooking%26subject_id%3D41&reason=revoked");
  });

  it("still reads an idle timeout as 'expired'", async () => {
    mount();
    await screen.findByText(/ready/);
    act(() => handler.current!({ type: "unauthenticated", code: "SESSION_EXPIRED" }));
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace.mock.calls[0][0]).toMatch(/reason=expired$/);
  });
});
