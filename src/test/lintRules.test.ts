import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";
import config from "../../eslint.config.mjs";

// Each rule of ux.md §3.3 (P6-U08) proved with a small wrong example and, beside it, the right way. The config is the real
// eslint.config.mjs, handed over as it is: a rule that is switched off, turned into a warning or loosened there fails here.

let eslint: ESLint;
beforeAll(() => {
  eslint = new ESLint({ cwd: process.cwd(), overrideConfigFile: true, overrideConfig: config as never });
});

const SCREEN = "src/app/admin/(panel)/example/ExampleScreen.tsx";

/**
 * What the rules say about `code`, one entry per message: "L1" for the L1 to L5 rules, the rule id for the others. Errors only
 * (severity 2): a warning does not stop CI, so for these tests it is as good as nothing.
 */
async function lint(code: string, filePath = SCREEN): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .filter((m) => m.severity === 2)
    .filter((m) => m.ruleId === "no-restricted-syntax" || m.ruleId?.startsWith("jsx-a11y/") || m.ruleId?.startsWith("@eslint-community/eslint-comments") || m.message.startsWith("Unused eslint-disable"))
    .map((m) => (m.ruleId === "no-restricted-syntax" ? m.message.split(":")[0] : (m.ruleId ?? m.message)));
}

const jsx = (body: string) => `export const A = () => (${body});`;

it("really reads the config: a syntax error is reported, and the file is not ignored", async () => {
  const [result] = await eslint.lintText("export const A = (", { filePath: SCREEN });
  expect(result.messages[0]?.fatal).toBe(true);
  expect(await eslint.isPathIgnored(SCREEN)).toBe(false);
});

describe("L1: no words in the JSX", () => {
  it.each([
    ["a text child", jsx("<p>Welcome back</p>")],
    ["an Arabic text child", jsx("<p>مرحبا بك</p>")],
    ["a string in braces", jsx('<p>{"Welcome back"}</p>')],
    ["a string in a fragment", jsx('<>{"Welcome back"}</>')],
    ["a string after &&", jsx('<p>{ok && "Saved now"}</p>')],
    ["a string after ??", jsx('<p>{name ?? "Guest"}</p>')],
    ["a string put together", jsx('<p>{count + " visits"}</p>')],
    ["the words of a template", jsx("<p>{`Hello there ${name}`}</p>")],
    ["an Arabic template in a branch", jsx("<p>{ok ? `مرحبا ${name}` : null}</p>")],
    ["a string three branches deep", jsx('<p>{a ? t("x") : b ? t("y") : c && "Saved now"}</p>')],
  ])("fails %s", async (_name, code) => {
    expect(await lint(code)).toEqual(["L1"]);
  });

  it("fails both branches of a condition", async () => {
    expect(await lint(jsx('<p>{ok ? "Saved now" : "Not saved"}</p>'))).toEqual(["L1", "L1"]);
  });

  it("allows what is not shown: a key, a comparison, an argument, an element's own props", async () => {
    expect(await lint(jsx('<p>{t(ok ? "form.saved" : "form.failed")}</p>'))).toEqual([]);
    expect(await lint(jsx('<div>{kind === "visit" ? <p data-testid="visit">{x}</p> : null}</div>'))).toEqual([]);
    expect(await lint(jsx('<p>{names.join("and so on")}</p>'))).toEqual([]);
    expect(await lint(jsx("<p>{`${from} – ${to}`}</p>"))).toEqual([]);
  });

  it("allows a message, a number, a symbol, a lone letter, and the tests", async () => {
    expect(await lint(jsx('<p>{t("welcome.title")}</p>'))).toEqual([]);
    expect(await lint(jsx("<p>12 · 5</p>"))).toEqual([]);
    expect(await lint(jsx("<p>×</p>"))).toEqual([]);
    expect(await lint(jsx("<p>Welcome back</p>"), "src/app/admin/(panel)/example/Example.test.tsx")).toEqual([]);
  });
});

describe("L2: no words in the names of controls", () => {
  it.each([
    ["aria-label", jsx('<button aria-label="Close the dialog" onClick={f} />')],
    ["aria-description", jsx('<div aria-description="Opens the booking" />')],
    ["placeholder", jsx('<input placeholder="Your name" />')],
    ["title", jsx('<Dialog title="Pick a time" />')],
    ["a literal in braces", jsx('<Dialog title={"Pick a time"} />')],
    // Button, TextField, Notice, EmptyState and the rest take the words they show through props of their own.
    ["label", jsx('<TextField label="Phone number" />')],
    ["hint", jsx('<TextField hint="Digits only" />')],
    ["description", jsx('<Dialog description="This cannot be undone" />')],
    ["a prop ending in Label", jsx('<Pager nextLabel="Next page" />')],
    ["a branch", jsx('<TextField label={ok ? "Phone number" : "Mobile"} />')],
    ["alt", jsx('<img alt="A cleaner at work" src={u} />')],
  ])("fails %s", async (_name, code) => {
    expect(await lint(code)).toContain("L2");
  });

  it("allows a message, a key, a format example that carries a reason, and enterKeyHint", async () => {
    expect(await lint(jsx('<button aria-label={t("close")} />'))).toEqual([]);
    expect(await lint(jsx('<input enterKeyHint="search" aria-label={t("q")} />'))).toEqual([]);
    expect(await lint(jsx('<TextField label={t("phone")} hint={t("hint")} error={null} />'))).toEqual([]);
    expect(
      await lint(
        jsx(`<input
          aria-label={t("phone")}
          // eslint-disable-next-line no-restricted-syntax -- L2: the shape of a phone number, not a word to translate
          placeholder="+9715XXXXXXXX"
        />`),
      ),
    ).toEqual([]);
  });
});

describe("L3: no physical direction in a class", () => {
  it.each([
    ["ml-", 'className="ml-2 text-sm"'],
    ["a negative mr-", 'className="-mr-1"'],
    ["pl-", 'className="pl-3"'],
    ["pr-", 'className="pr-3"'],
    ["left-", 'className="absolute left-0 top-0"'],
    ["right-", 'className="absolute right-2"'],
    ["border-l", 'className="border-l border-line"'],
    ["border-r-", 'className="border-r-2"'],
    ["rounded-l-", 'className="rounded-l-md"'],
    ["rounded-tr-", 'className="rounded-tr-lg"'],
    ["text-left", 'className="text-left"'],
    ["text-right", 'className="text-right"'],
    ["float-right", 'className="float-right"'],
    ["behind a variant", 'className="md:ml-4"'],
    ["behind an rtl variant", 'className="rtl:mr-2"'],
    ["behind an arbitrary variant", 'className="[&>svg]:pl-1"'],
    ["in a clsx call", 'className={clsx("flex", on && "pl-2")}'],
    ["in a template", "className={`flex ${on ? 'mr-2' : ''}`}"],
  ])("fails %s", async (_name, attribute) => {
    expect(await lint(jsx(`<div ${attribute} />`))).toContain("L3");
  });

  it("allows the logical ones and what only looks alike", async () => {
    expect(await lint(jsx('<div className="ms-2 me-2 ps-3 pe-3 start-0 end-0 border-s border-e rounded-s-md rounded-ee-lg text-start text-end float-start" />'))).toEqual([]);
    expect(await lint(jsx('<div className="mt-2 mb-2 pt-1 pb-1 border-t border-b text-ink-900 left-aligned-not-a-class-but" />'))).toEqual(["L3"]);
    expect(await lint(jsx('<div className="mt-2 pb-1 text-sm border-line" />'))).toEqual([]);
    expect(await lint('export const f = (left: number, right: number) => left + right;')).toEqual([]);
  });
});

describe("L4: an icon that points somewhere mirrors in RTL", () => {
  it.each(["ChevronLeft", "ChevronRight", "ChevronsLeft", "ChevronsRight", "ArrowLeft", "ArrowRight", "Undo2", "Redo2", "LogIn", "LogOut", "CornerDownLeft", "CornerDownRight"])(
    "fails %s without a mirror",
    async (icon) => {
      expect(await lint(jsx(`<${icon} aria-hidden className="size-4" />`))).toEqual(["L4"]);
      expect(await lint(jsx(`<${icon} aria-hidden />`))).toEqual(["L4"]);
    },
  );

  it.each(["rtl:-scale-x-100", "rtl:rotate-180", "ltr:rotate-180"])("allows %s", async (mirror) => {
    expect(await lint(jsx(`<ChevronLeft aria-hidden className="size-4 ${mirror}" />`))).toEqual([]);
    expect(await lint(jsx(`<ArrowRight aria-hidden className={clsx("size-4", on && "x", \`${mirror}\`)} />`))).toEqual([]);
  });

  it("leaves the icons that do not point alone", async () => {
    expect(await lint(jsx('<ChevronDown aria-hidden className="size-4" />'))).toEqual([]);
    expect(await lint(jsx('<X aria-hidden className="size-4" />'))).toEqual([]);
  });
});

describe("L5: numbers and dates only through the helpers", () => {
  it.each([
    ["toLocaleString", "export const f = (n: number) => n.toLocaleString();"],
    ["toLocaleDateString", 'export const f = (d: Date) => d.toLocaleDateString("en-GB");'],
    ["toLocaleTimeString", "export const f = (d: Date) => d.toLocaleTimeString();"],
    ["new Intl.NumberFormat", 'export const f = (n: number) => new Intl.NumberFormat("en-US").format(n);'],
    ["new Intl.DateTimeFormat", 'export const f = (d: Date) => new Intl.DateTimeFormat("en-GB").format(d);'],
    ["Intl.NumberFormat without new", 'export const f = (n: number) => Intl.NumberFormat("en-US").format(n);'],
  ])("fails %s", async (_name, code) => {
    expect(await lint(code)).toEqual(["L5"]);
  });

  it("allows the helpers themselves, and the tests", async () => {
    const code = 'export const f = (d: Date) => new Intl.DateTimeFormat("en-GB").format(d);';
    expect(await lint(code, "src/lib/admin/format.ts")).toEqual([]);
    expect(await lint('export const f = (n: number) => n.toLocaleString("en-US");', "src/lib/money.ts")).toEqual([]);
    expect(await lint(code, "src/lib/admin/format.test.ts")).toEqual([]);
    expect(await lint('import { formatCount } from "@/lib/admin/format"; export const f = (n: number) => formatCount(n);')).toEqual([]);
  });

  it("still holds the other rules in the helpers", async () => {
    expect(await lint('export const c = clsx("ml-2");', "src/lib/admin/format.ts")).toEqual(["L3"]);
  });
});

describe("L7: accessibility rules of jsx-a11y", () => {
  it.each([
    ["an image without alt", jsx("<img src={u} />"), "jsx-a11y/alt-text"],
    ["an empty link", jsx("<a href={u} />"), "jsx-a11y/anchor-has-content"],
    ["a click on a div", jsx("<div onClick={f}>{t('x')}</div>"), "jsx-a11y/click-events-have-key-events"],
    ["a role that does not exist", jsx('<div role="menue">{t("x")}</div>'), "jsx-a11y/aria-role"],
    ["a label that names nothing", jsx("<label><input type='checkbox' /></label>"), "jsx-a11y/label-has-associated-control"],
    ["a made-up aria attribute", jsx('<div aria-labelledbyy="x" />'), "jsx-a11y/aria-props"],
    ["autofocus outside the sign-in pages", jsx("<input autoFocus aria-label={t('x')} />"), "jsx-a11y/no-autofocus"],
    ["a tabindex on a paragraph", jsx("<p tabIndex={0}>{t('x')}</p>"), "jsx-a11y/no-noninteractive-tabindex"],
    ["a menu role that cannot take focus", jsx('<div role="menu" onKeyDown={f}>{t("x")}</div>'), "jsx-a11y/interactive-supports-focus"],
  ])("fails %s", async (_name, code, rule) => {
    expect(await lint(code)).toContain(rule);
  });

  it("allows what is right: a label with its field, a button, a focusable tab panel, autofocus on the sign-in page", async () => {
    expect(await lint(jsx('<label>{t("x")}<input /></label>'))).toEqual([]);
    expect(await lint(jsx('<label htmlFor="a">{t("x")}</label>'))).toEqual([]);
    expect(await lint(jsx('<button onClick={f}>{t("x")}</button>'))).toEqual([]);
    expect(await lint(jsx('<div role="tabpanel" tabIndex={0}>{t("x")}</div>'))).toEqual([]);
    expect(await lint(jsx("<input autoFocus aria-label={t('x')} />"), "src/app/admin/(auth)/login/LoginForm.tsx")).toEqual([]);
  });
});

describe("L8: no disable comment without its rule and its reason", () => {
  it("fails a disable with no reason", async () => {
    const code = `// eslint-disable-next-line no-restricted-syntax\n${jsx("<p>Welcome back</p>")}`;
    expect(await lint(code)).toContain("@eslint-community/eslint-comments/require-description");
  });

  it("fails a blanket disable", async () => {
    expect(await lint(`/* eslint-disable -- all of it */\n${jsx("<p>Welcome back</p>")}\n/* eslint-enable */`)).toContain("@eslint-community/eslint-comments/no-unlimited-disable");
    expect(await lint(`// eslint-disable-next-line -- all of it\n${jsx("<p>Welcome back</p>")}`)).toContain("@eslint-community/eslint-comments/no-unlimited-disable");
  });

  it("fails a disable that is never closed", async () => {
    expect(await lint(`/* eslint-disable no-restricted-syntax -- a block of text */\n${jsx("<p>Welcome back</p>")}`)).toContain("@eslint-community/eslint-comments/disable-enable-pair");
  });

  it("fails a disable that disables nothing", async () => {
    const code = `// eslint-disable-next-line no-restricted-syntax -- there is nothing to disable here\n${jsx("<p>{t('x')}</p>")}`;
    expect((await lint(code)).some((m) => m.startsWith("Unused eslint-disable"))).toBe(true);
  });

  it("allows a disable with its rule and its reason that does disable something", async () => {
    const code = `export const A = () => (\n  <div>\n    {/* eslint-disable-next-line no-restricted-syntax -- L1: the brand name is a logotype, the same in both languages */}\n    <span>Tarteeba</span>\n  </div>\n);`;
    expect(await lint(code)).toEqual([]);
  });
});
