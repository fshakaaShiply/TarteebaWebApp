/*
 * The record of message problems a component test rendered (P6-U06): a missing message, a formatting error, an invalid
 * message. renderWithProviders' `onError` writes here and vitest.setup.ts fails the test that caused them. The store
 * sits on globalThis and this file imports nothing, so a setup file can read it before any module of the app loads.
 */

interface Store {
  problems: string[];
  checks: number;
}

const store = (): Store => {
  const g = globalThis as { __intlProblems?: Store };
  return (g.__intlProblems ??= { problems: [], checks: 0 });
};

/** Pass as `onError` of a NextIntlClientProvider (or createTranslator). */
export function recordIntlProblem(error: { message: string }): void {
  const text = error.message.replace(/\s+/g, " ").slice(0, 300);
  const { problems } = store();
  if (!problems.includes(text)) problems.push(text);
}

/** The problems since the last call, cleared; counts the call, so a test can prove the setup file runs it. */
export function takeIntlProblems(): string[] {
  const s = store();
  s.checks += 1;
  const taken = s.problems;
  s.problems = [];
  return taken;
}

/** Fails with the recorded problems (and clears them): what vitest.setup.ts runs after every test. */
export function assertNoIntlProblems(): void {
  const problems = takeIntlProblems();
  if (problems.length > 0) throw new Error(`Message problems while rendering:\n  ${problems.join("\n  ")}`);
}

/** How many times takeIntlProblems ran (once per test when vitest.setup.ts is wired). */
export const intlChecksRun = (): number => store().checks;
