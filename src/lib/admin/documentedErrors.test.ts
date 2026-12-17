import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import ar from "@/messages/ar.json";
import en from "@/messages/en.json";
import { AUDIT_ERROR_CODES } from "./audit/errors";
import { CUSTOMER_ERROR_CODES } from "./customers/errors";
import { CODE_MESSAGES } from "./errors";
import { FINANCE_ERROR_CODES } from "./finance/errors";
import { LEGAL_ERROR_CODES } from "./legal/errors";
import { QUALITY_ERROR_CODES } from "./quality/errors";
import { USERS_ERROR_CODES } from "./users/errors";
import { WAITLIST_ERROR_CODES, WORKFORCE_ERROR_CODES } from "./workforce/errors";

/*
 * A7b §1.1 documents the error codes of every Phase 5 route in openapi.json. This walks the generated schema (the copy of
 * that document the app builds on) for the routes the finance, quality, settings and booking screens call, and checks that
 * every documented code has a clear message of ours in Arabic and English: a code never reaches staff raw. A code answered
 * by a middleware for every route (VALIDATION_FAILED, UNAUTHENTICATED …) is worded in admin.errors too.
 */

const schema = readFileSync(join(process.cwd(), "src", "lib", "api", "schema.d.ts"), "utf8");

/** The codes an operation documents: `code: "X"` inside its own block of `operations`. */
function documentedCodes(operationId: string): string[] {
  const start = schema.indexOf(`\n    "${operationId}": {`);
  if (start < 0) throw new Error(`No operation ${operationId} in the schema`);
  const next = schema.indexOf('\n    "', start + 10);
  const block = schema.slice(start, next < 0 ? undefined : next);
  return [...new Set([...block.matchAll(/code: "([A-Z][A-Z0-9_]+)";/g)].map((m) => m[1]))];
}

/** Every operation id of the schema that starts with one of the prefixes. */
function operationIds(prefixes: readonly string[]): string[] {
  const ids = [...schema.slice(schema.indexOf("export interface operations")).matchAll(/\n    "([a-z][a-z0-9.-]+)": \{/g)].map((m) => m[1]);
  return ids.filter((id) => prefixes.some((p) => id.startsWith(p)));
}

function get(messages: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, p) => (o && typeof o === "object" ? (o as Record<string, unknown>)[p] : undefined), messages);
}

const SCREENS: { name: string; prefixes: string[]; own: readonly string[]; ownNamespace: string }[] = [
  // W5b: the customers, privacy, workforce, waitlist and fleet screens (A7b §1.1: Customers and privacy, Workforce, Waitlist).
  { name: "A07 customers and privacy", prefixes: ["admin.identity.customers.", "admin.identity.privacy-requests."], own: CUSTOMER_ERROR_CODES, ownNamespace: "admin.customers.errors" },
  { name: "A07 legal pages and FAQ", prefixes: ["admin.settings.pages.", "admin.settings.faq."], own: LEGAL_ERROR_CODES, ownNamespace: "admin.legal.errors" },
  { name: "A05 workforce", prefixes: ["admin.workforce."], own: WORKFORCE_ERROR_CODES, ownNamespace: "admin.workers.errors" },
  { name: "A04 waitlist", prefixes: ["admin.scheduling.waitlist."], own: WAITLIST_ERROR_CODES, ownNamespace: "admin.waitlist.errors" },
  { name: "A09 finance", prefixes: ["admin.payment.", "admin.billing.", "admin.reporting.exports."], own: FINANCE_ERROR_CODES, ownNamespace: "admin.finance.errors" },
  { name: "A10 quality", prefixes: ["admin.quality."], own: QUALITY_ERROR_CODES, ownNamespace: "admin.quality.errors" },
  // P6 (A6): the audit log's three reads. AUDIT_PERIOD_TOO_LONG reads as the API's own sentence, with ours when it has none.
  { name: "A13 audit log", prefixes: ["admin.audit."], own: AUDIT_ERROR_CODES, ownNamespace: "admin.audit.errors" },
  { name: "A12 reports", prefixes: ["admin.reporting.reports."], own: [], ownNamespace: "admin.errors" },
  // P6 (A5): staff users, roles and permissions of API slice A2. The re-entry codes are worded at their field (admin.errors.*).
  { name: "A13 users and roles", prefixes: ["admin.identity.staff-users.", "admin.identity.roles.", "admin.identity.permissions."], own: USERS_ERROR_CODES, ownNamespace: "admin.users.errors" },
  { name: "A11 settings", prefixes: ["admin.settings.update"], own: [], ownNamespace: "admin.errors" },
  { name: "A03 reschedule", prefixes: ["admin.booking.bookings.reschedule"], own: [], ownNamespace: "admin.errors" },
];

/**
 * Codes a screen words by its own component, with the details the API sends (so they have no entry in the shared list):
 *  - RECOVERY_VISIT_LOCKED: the reschedule dialog's notice and its link to the case (admin.bookings.reschedule.recoveryLocked*);
 *  - INVALID_SETTING_VALUE and CAPACITY_SHORTFALL: the settings dialog (the range sentences, the shortfall list);
 *  - INVALID_STATE: the API's own sentence names the status or the transition, in the request language.
 */
const OWN_COMPONENT: Record<string, string> = {
  RECOVERY_VISIT_LOCKED: "admin.bookings.reschedule.recoveryLockedBody",
  INVALID_STATE: "admin.errors.invalidState",
  // The manual booking's phone lookup (GET /admin/customers/lookup) words the countries served itself.
  PHONE_COUNTRY_NOT_SUPPORTED: "admin.manual.phoneCountry",
  RATE_LIMITED: "admin.errors.rateLimited",
  // The re-entry dialog words a locked account at its password field (admin.errors.accountLocked, with the minutes).
  ACCOUNT_LOCKED: "admin.errors.accountLocked",
  // POST /admin/exports for the audit log (a text search over 31 days): the API's own sentence, ours when it has none (useExport).
  AUDIT_PERIOD_TOO_LONG: "admin.audit.errors.AUDIT_PERIOD_TOO_LONG_plain",
};

describe("every documented error code of the Phase 5 routes has a message in both languages (A7b §1.1)", () => {
  for (const screen of SCREENS) {
    describe(screen.name, () => {
      const ids = operationIds(screen.prefixes);
      const codes = [...new Set(ids.flatMap(documentedCodes))].sort();

      it("walks routes and codes", () => {
        expect(ids.length).toBeGreaterThan(0);
        expect(codes.length).toBeGreaterThan(0);
      });

      it.each(["ar", "en"] as const)("words each code (%s)", (locale) => {
        const messages = locale === "ar" ? ar : en;
        const missing: string[] = [];
        for (const code of codes) {
          const shared = CODE_MESSAGES[code];
          const keys = [shared ? `admin.errors.${shared}` : null, (screen.own as readonly string[]).includes(code) ? `${screen.ownNamespace}.${code}` : null, OWN_COMPONENT[code] ?? null].filter(Boolean) as string[];
          if (!keys.some((key) => typeof get(messages, key) === "string" && (get(messages, key) as string).length > 3)) missing.push(code);
        }
        expect(missing, `codes of ${screen.name} without a ${locale} message`).toEqual([]);
      });
    });
  }
});
