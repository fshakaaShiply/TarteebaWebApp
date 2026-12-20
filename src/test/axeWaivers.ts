/*
 * Waivers of the axe helper (src/test/axe.ts, P6-U07). A waiver lets ONE rule pass for ONE test name, and says why; a
 * waiver without a reason, or one that no longer matches a violation, fails the helper. The list is empty on purpose: a
 * violation is fixed in the component. Add an entry only for what jsdom or the test's own scaffolding causes, never to
 * silence a real component.
 *
 *   { rule: "aria-allowed-role", name: "FooPanel", reason: "the test renders the panel without its page landmark" }
 */
export type AxeWaiver = { rule: string; name: string; reason: string };

export const AXE_WAIVERS: readonly AxeWaiver[] = [];
