/*
 * Messages whose ICU arguments differ between Arabic and English on purpose (P6-U07). Each entry is the full key and
 * the reason; a key that no longer differs fails icu.test.ts, so the list cannot go stale.
 */
export const ICU_EXCEPTIONS: Record<string, string> = {
  "admin.finance.moved.waiting": "Arabic names the thing moved (a select on `kind`) because its grammatical gender changes the sentence; English has one form.",
  "admin.finance.moved.renewed": "Arabic names the thing moved (a select on `kind`) because its grammatical gender changes the sentence; English has one form.",
};
