// A made-up component for src/messages/keyUsageScan.test.ts: every call below is one the scanner must understand.
// It is never rendered, never imported and holds no real message keys.
import { createTranslator, useTranslations } from "next-intl";

type Translate = (key: string, values?: Record<string, string | number>) => string;
type Mode = "fast" | "slow";

function helper(t: Translate) {
  return t("fromHelper");
}

export function Sample({ mode, code }: { mode: Mode; code: string }) {
  const t = useTranslations("sample");
  const root = useTranslations();
  const guarded = t.has(`dyn.${code}`) ? t(`dyn.${code}`) : "";
  const made = createTranslator({ locale: "en", messages: {}, namespace: "made" as never }) as unknown as Translate;
  return [
    t("plain"),
    t("withArgs", { name: "x" }),
    t("noArgsGiven"),
    t(`mode.${mode}`),
    t(`dyn.${code}`),
    t("optional" as never),
    t.rich("rich", { b: () => "", n: 1 }),
    t.raw("group"),
    root("top.level"),
    guarded,
    helper(t as unknown as Translate),
    made("inMade"),
  ];
}
