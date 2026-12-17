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

/** Handed a translator at one call and something else at the other: what the second one shows is unknown. */
function half(t: Translate) {
  return t("half");
}

/** An error describer: the figures of LIMIT are put in by the case before the general call. */
function describeCode(t: Translate, code: string) {
  return code === "LIMIT" ? t("LIMIT", { max: 3 }) : t(code);
}

/** Translators that are not called by the name they were made under. */
export function Chosen({ kind, code, words }: { kind: "first" | "second"; code: string; words: { t: ReturnType<typeof useTranslations> } }) {
  const first = useTranslations("sample");
  const second = useTranslations("second");
  const t = kind === "first" ? first : second;
  const again = first;
  return [
    t("chosen"),
    (kind === "first" ? first : second)("chosenInPlace"),
    again("otherName"),
    useTranslations("sample")("direct"),
    words.t("held"),
    half(first as unknown as Translate),
    half((key) => key),
    describeCode(first as unknown as Translate, code),
  ];
}
