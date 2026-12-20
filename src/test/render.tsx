import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement, ReactNode } from "react";
import { ToastProvider } from "@/components/admin";
import { hasAnyPermission } from "@/lib/admin/nav";
import { AdminSessionProvider, type AdminSession } from "@/lib/admin/session";
import type { StaffMe } from "@/lib/admin/types";
import ar from "@/messages/ar.json";
import en from "@/messages/en.json";
import { recordIntlProblem } from "./intlProblems";

/** A signed-in staff session holding `permissions` (for screens behind RequirePermission). */
export function testSession(permissions: readonly string[], me: Partial<StaffMe> = {}): AdminSession {
  return {
    me: {
      id: 1,
      name: "Test Admin",
      email: "admin@example.test",
      locale: "en",
      roles: ["system_admin"],
      permissions: [...permissions],
      session: { idle_timeout_minutes: 30 },
      two_factor_enabled: true,
      two_factor_setup_required: false,
      ...me,
    },
    can: (permission) => permissions.includes(permission),
    canAny: (wanted) => hasAnyPermission([...permissions], wanted),
    setupRequired: false,
    logout: async () => undefined,
  };
}

/**
 * Renders with the providers every admin screen expects: messages (en by default), React Query and toasts.
 * A missing or broken message fails the test (vitest.setup.ts reads what `onError` recorded, P6-U06).
 * `permissions` also wraps the UI in a signed-in admin session (useAdminSession / RequirePermission).
 */
export function renderWithProviders(
  ui: ReactElement,
  { locale = "en", permissions, me, ...options }: { locale?: "ar" | "en"; permissions?: readonly string[]; /** Overrides of the signed-in person (e.g. two-factor off). */ me?: Partial<StaffMe> } & RenderOptions = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  function Wrapper({ children }: { children: ReactNode }) {
    const content = permissions ? <AdminSessionProvider session={testSession(permissions, me)}>{children}</AdminSessionProvider> : children;
    return (
      <NextIntlClientProvider locale={locale} messages={locale === "ar" ? ar : en} timeZone="Asia/Dubai" onError={recordIntlProblem}>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>{content}</ToastProvider>
        </QueryClientProvider>
      </NextIntlClientProvider>
    );
  }
  return { queryClient, ...render(ui, { wrapper: Wrapper, ...options }) };
}
