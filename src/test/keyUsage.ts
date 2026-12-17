import { join, relative, sep } from "node:path";
import ts from "typescript";

/*
 * The scanner behind src/messages/keyUsage.test.ts (P6-U05). It builds a TypeScript program over src and finds every
 * message call, with the namespace it was made under and the keys it can take, using the type checker:
 *
 *   - Translators are the results of useTranslations(ns?), getTranslations(ns | { namespace }) and
 *     createTranslator({ namespace }). Their calls are t(key), t.rich, t.markup, t.raw (key needed) and t.has (probe).
 *   - A translator is known by its type wherever it is called: through a variable, called where it is made
 *     (useTranslations("a")("key")), chosen by a condition (both namespaces count) or held in an object. One whose namespace
 *     cannot be found is still reported (namespaces: null), never left out.
 *   - A translator handed to another function (a `Translate` parameter, a component's `t` prop) or given another name takes
 *     the namespaces of the translators it is handed at every place the checker can see, to a fixed point. A place that
 *     hands it something else leaves the rest unknown: it is listed in `unresolved`. Not seen: a translator a function of
 *     ours returns under a type of ours; return next-intl's own type instead.
 *   - A key is a literal, or an expression whose type is a union of literals (template keys over a union expand into
 *     one key each). Anything else is "dynamic" and must be registered in src/messages/dynamic-keys.ts. `as never` behind a
 *     key only quiets the compiler: it changes nothing here.
 */

export type Method = "call" | "rich" | "markup" | "raw" | "has";

export interface MessageUse {
  /** Path under src, with forward slashes. */
  file: string;
  line: number;
  method: Method;
  /** The callee as written (`t`, `t.rich`, `props.t`). */
  callee: string;
  /** Text of the key argument. */
  keyText: string;
  /** Namespaces the translator was made with; null when the translator's origin could not be found. */
  namespaces: string[] | null;
  /** Keys (relative to the namespace) when the argument is a literal or a union of literals; null when dynamic. */
  keys: string[] | null;
  /** Property names of an object literal given as values; null when absent, a variable or holding a spread. */
  passed: string[] | null;
  /** True when the call has no values argument at all. */
  noValues: boolean;
  /** True when the call only runs once `<translator>.has(<same key>)` said the message exists (a lookup with a fallback). */
  guarded: boolean;
}

export interface ScanResult {
  uses: MessageUse[];
  /** Factory calls whose namespace argument is not a literal. */
  dynamicNamespaces: { file: string; line: number; text: string }[];
  /** What is handed to a parameter that takes translators elsewhere, when it is not a translator that can be followed. */
  unresolved: { file: string; line: number; text: string }[];
  /** Values of a generated schema enum, by name (components["schemas"][name]); null when it is not a union of literals. */
  schemaEnum: (name: string) => string[] | null;
}

const FACTORIES = new Set(["useTranslations", "getTranslations", "createTranslator"]);
const EITHER = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken]);
const METHODS: Record<string, Method> = { rich: "rich", markup: "markup", raw: "raw", has: "has" };

const strip = (node: ts.Expression): ts.Expression => {
  let n = node;
  for (;;) {
    if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression(n) || ts.isTypeAssertionExpression(n)) n = n.expression;
    else if (ts.isAwaitExpression(n)) n = n.expression;
    else return n;
  }
};

export function scanKeyUsage(root = process.cwd()): ScanResult {
  const configPath = join(root, "tsconfig.json");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  const srcDir = join(root, "src") + sep;
  const names = parsed.fileNames.filter((f) => {
    const p = f.replace(/\//g, sep);
    return p.startsWith(srcDir) && /\.tsx?$/.test(p) && !/\.d\.ts$/.test(p) && !/\.test\.tsx?$/.test(p) && !p.startsWith(join(srcDir, "test") + sep);
  });
  // schema.d.ts is part of the program through the imports; keep it reachable even if nothing imports it.
  const schemaFile = join(srcDir, "lib", "api", "schema.d.ts");
  const program = ts.createProgram({ rootNames: [...names, schemaFile], options: { ...parsed.options, noEmit: true } });
  const checker = program.getTypeChecker();
  const rel = (f: string) => relative(srcDir, f).split(sep).join("/");

  const sources = names
    .map((f) => program.getSourceFile(f))
    .filter((s): s is ts.SourceFile => s !== undefined);

  const lineOf = (n: ts.Node) => n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const symbolOf = (n: ts.Node): ts.Symbol | undefined => {
    let s = checker.getSymbolAtLocation(n);
    if (s && s.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s);
    return s;
  };

  /** Literal strings an expression can be: its type's literal or union of literals; null otherwise. */
  const literals = (expr: ts.Expression): string[] | null => {
    const out: string[] = [];
    const walk = (t: ts.Type): boolean => {
      if (t.isStringLiteral()) {
        out.push(t.value);
        return true;
      }
      if (t.isUnion()) return t.types.every(walk);
      return false;
    };
    if (walk(checker.getTypeAtLocation(expr)) && out.length > 0) return out;
    // A template over unions of literals (`errors.${field}`): the type of the template itself is plain string unless the
    // callee asks for a key type, so expand it here, one key per combination.
    const e = strip(expr);
    if (ts.isTemplateExpression(e)) {
      let combos: string[] = [e.head.text];
      for (const span of e.templateSpans) {
        const values = literals(span.expression);
        if (!values || combos.length * values.length > 2000) return null;
        combos = combos.flatMap((c) => values.map((v) => c + v + span.literal.text));
      }
      return combos;
    }
    return null;
  };

  // ---- 1. translator factories and the variables that hold them -------------------------------------------------
  const translators = new Map<ts.Symbol, Set<string>>();
  const dynamicNamespaces: ScanResult["dynamicNamespaces"] = [];

  const factoryName = (call: ts.CallExpression): string | null => {
    const callee = call.expression;
    if (!ts.isIdentifier(callee) || !FACTORIES.has(callee.text)) return null;
    const sym = symbolOf(callee);
    const from = sym?.declarations?.[0]?.getSourceFile().fileName ?? "";
    // next-intl re-exports createTranslator from use-intl.
    return /next-intl|use-intl/.test(from) ? callee.text : null;
  };

  const namespacesOfFactory = (call: ts.CallExpression, name: string): string[] | null => {
    const arg = call.arguments[0];
    if (!arg) return [""];
    let target: ts.Expression | undefined = strip(arg);
    if (ts.isObjectLiteralExpression(target)) {
      const prop = target.properties.find((p): p is ts.PropertyAssignment | ts.ShorthandPropertyAssignment => (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && p.name.getText() === "namespace");
      if (!prop) return [""];
      target = ts.isPropertyAssignment(prop) ? strip(prop.initializer) : prop.name;
    } else if (name === "createTranslator") return [""];
    return literals(target);
  };

  const bindingOf = (call: ts.CallExpression): ts.Symbol | null => {
    let n: ts.Node = call;
    while (n.parent && (ts.isAwaitExpression(n.parent) || ts.isParenthesizedExpression(n.parent) || ts.isAsExpression(n.parent) || ts.isNonNullExpression(n.parent))) n = n.parent;
    const p = n.parent;
    if (p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return symbolOf(p.name) ?? null;
    // const [a, t] = await Promise.all([..., getTranslations(..)]): the element at the same position.
    if (p && ts.isArrayLiteralExpression(p)) {
      const index = p.elements.indexOf(n as ts.Expression);
      let all: ts.Node = p.parent;
      if (all && ts.isCallExpression(all) && /^Promise\.all/.test(all.expression.getText())) {
        while (all.parent && (ts.isAwaitExpression(all.parent) || ts.isParenthesizedExpression(all.parent))) all = all.parent;
        const decl = all.parent;
        if (decl && ts.isVariableDeclaration(decl) && ts.isArrayBindingPattern(decl.name)) {
          const el = decl.name.elements[index];
          if (el && ts.isBindingElement(el) && ts.isIdentifier(el.name)) return symbolOf(el.name) ?? null;
        }
      }
    }
    return null;
  };

  const factoryNamespaces = new Map<ts.CallExpression, string[]>();
  for (const sf of sources) {
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const name = factoryName(node);
        if (name) {
          const namespaces = namespacesOfFactory(node, name);
          if (!namespaces) dynamicNamespaces.push({ file: rel(sf.fileName), line: lineOf(node), text: node.getText() });
          else {
            factoryNamespaces.set(node, namespaces);
            const sym = bindingOf(node);
            if (sym) {
              const set = translators.get(sym) ?? new Set<string>();
              namespaces.forEach((n) => set.add(n));
              translators.set(sym, set);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  // ---- 2. translators handed to functions and components --------------------------------------------------------
  const namespacesOfExpr = (expr: ts.Expression): Set<string> | null => {
    const e = strip(expr);
    // kind === "request" ? request : customer, or a ?? b: a key must exist under both. One side unknown leaves it unknown.
    const sides = ts.isConditionalExpression(e) ? [e.whenTrue, e.whenFalse] : ts.isBinaryExpression(e) && EITHER.has(e.operatorToken.kind) ? [e.left, e.right] : null;
    if (sides) {
      const [a, b] = sides.map(namespacesOfExpr);
      return a && b ? new Set([...a, ...b]) : null;
    }
    if (ts.isIdentifier(e)) {
      const s = symbolOf(e);
      return (s && translators.get(s)) ?? null;
    }
    if (ts.isCallExpression(e)) {
      const ns = factoryNamespaces.get(e);
      return ns ? new Set(ns) : null;
    }
    return null;
  };

  const addTo = (target: ts.Symbol | undefined, from: Set<string> | null): boolean => {
    if (!target || !from) return false;
    const set = translators.get(target) ?? new Set<string>();
    const before = set.size;
    from.forEach((n) => set.add(n));
    translators.set(target, set);
    return set.size !== before;
  };

  type Hand = { to: ts.Symbol; expr: ts.Expression };
  /** What can stand for a translator made elsewhere: another name for it, or a choice between two. */
  const isAlias = (expr: ts.Expression) => {
    const e = strip(expr);
    return ts.isIdentifier(e) || ts.isConditionalExpression(e) || (ts.isBinaryExpression(e) && EITHER.has(e.operatorToken.kind));
  };
  const hands: Hand[] = [];
  for (const sf of sources) {
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && isAlias(node.initializer)) {
        const sym = symbolOf(node.name);
        if (sym) hands.push({ to: sym, expr: node.initializer });
      }
      if (ts.isCallExpression(node) && !factoryName(node)) {
        const decl = checker.getResolvedSignature(node)?.getDeclaration();
        if (decl && "parameters" in decl) {
          node.arguments.forEach((arg, i) => {
            const param = decl.parameters[i];
            if (param && ts.isIdentifier(param.name)) {
              const sym = symbolOf(param.name);
              if (sym) hands.push({ to: sym, expr: arg });
            }
          });
        }
      }
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tagSym = symbolOf(node.tagName);
        const decl = tagSym?.declarations?.[0];
        let fn: ts.SignatureDeclaration | undefined;
        if (decl && (ts.isFunctionDeclaration(decl) || ts.isFunctionExpression(decl) || ts.isArrowFunction(decl))) fn = decl;
        else if (decl && ts.isVariableDeclaration(decl) && decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))) fn = decl.initializer;
        const first = fn?.parameters[0];
        if (first && ts.isObjectBindingPattern(first.name)) {
          const pattern = first.name;
          for (const attr of node.attributes.properties) {
            if (!ts.isJsxAttribute(attr) || !attr.initializer || !ts.isJsxExpression(attr.initializer) || !attr.initializer.expression) continue;
            const name = attr.name.getText();
            const el = pattern.elements.find((x) => (x.propertyName ? x.propertyName.getText() : x.name.getText()) === name);
            if (el && ts.isIdentifier(el.name)) {
              const sym = symbolOf(el.name);
              if (sym) hands.push({ to: sym, expr: attr.initializer.expression });
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const h of hands) if (addTo(h.to, namespacesOfExpr(h.expr))) changed = true;
  }
  const unresolved = hands
    .filter((h) => translators.has(h.to) && !namespacesOfExpr(h.expr))
    .map((h) => ({ file: rel(h.expr.getSourceFile().fileName), line: lineOf(h.expr), text: h.expr.getText().replace(/\s+/g, " ") }));

  // ---- 3. the calls ---------------------------------------------------------------------------------------------
  /** A translator by its type: next-intl's own (callable, with rich, raw and has), or a function of ours taking a `key`. */
  const looksLikeTranslator = (expr: ts.Expression): boolean => {
    const type = checker.getTypeAtLocation(expr);
    const sigs = type.getCallSignatures();
    if (sigs.length > 0 && ["rich", "raw", "has"].every((name) => type.getProperty(name))) return true;
    if (!(sigs.length > 0 && sigs.every((s) => s.parameters[0]?.name === "key"))) return false;
    // A parameter, a destructured prop or a function-typed property: not a declared function or a method (Map.get).
    const decl = symbolOf(expr)?.declarations?.[0];
    return decl !== undefined && (ts.isParameter(decl) || ts.isBindingElement(decl) || ts.isPropertySignature(decl) || ts.isPropertyDeclaration(decl));
  };

  /** Text of a key expression without `as never` / parentheses, for comparing a probe with the call it guards. */
  const keyTextOf = (e: ts.Expression) => strip(e).getText().replace(/\s+/g, " ");

  /** Is `call` the answer of an `if (t.has(k))`, `t.has(k) ? … : …` or `t.has(k) && …` for the same translator and key? */
  const isGuarded = (call: ts.CallExpression, holder: string, keyArg: ts.Expression): boolean => {
    const wanted = keyTextOf(keyArg);
    const probes = (cond: ts.Node): boolean => {
      let found = false;
      const look = (n: ts.Node) => {
        if (ts.isCallExpression(n) && n.expression.getText() === `${holder}.has` && n.arguments[0] && keyTextOf(n.arguments[0]) === wanted) found = true;
        ts.forEachChild(n, look);
      };
      look(cond);
      return found;
    };
    for (let n: ts.Node = call; n.parent; n = n.parent) {
      const p = n.parent;
      if (ts.isConditionalExpression(p) && p.whenTrue === n && probes(p.condition)) return true;
      if (ts.isIfStatement(p) && p.thenStatement === n && probes(p.expression)) return true;
      if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && p.right === n && probes(p.left)) return true;
      if (ts.isFunctionLike(p) || ts.isSourceFile(p)) break;
    }
    return false;
  };

  const uses: MessageUse[] = [];
  for (const sf of sources) {
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && !factoryName(node)) {
        const callee = node.expression;
        const called = strip(callee);
        const isTranslator = (e: ts.Expression) => namespacesOfExpr(e) !== null || looksLikeTranslator(e);
        let method: Method | null = null;
        let holder: ts.Expression | null = null;
        if (ts.isPropertyAccessExpression(called) && METHODS[called.name.text] && isTranslator(called.expression)) {
          method = METHODS[called.name.text];
          holder = called.expression;
        } else if (isTranslator(called)) {
          // A function that only answers whether a key exists (`has(key): boolean`) is a probe, not a message.
          const returnsBoolean = checker.getTypeAtLocation(called).getCallSignatures().every((sig) => (sig.getReturnType().flags & ts.TypeFlags.BooleanLike) !== 0);
          method = returnsBoolean ? "has" : "call";
          holder = called;
        }
        const keyArg = node.arguments[0];
        if (method && holder && keyArg) {
          const set = namespacesOfExpr(holder);
          const valuesArg = method === "has" || method === "raw" ? undefined : node.arguments[1];
          let passed: string[] | null = null;
          if (valuesArg) {
            const v = strip(valuesArg);
            if (ts.isObjectLiteralExpression(v) && v.properties.every((p) => ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p) || ts.isMethodDeclaration(p))) {
              passed = v.properties.map((p) => (p.name as ts.PropertyName).getText().replace(/^["']|["']$/g, ""));
            }
          }
          uses.push({
            file: rel(sf.fileName),
            line: lineOf(node),
            method,
            callee: callee.getText(),
            keyText: keyArg.getText(),
            namespaces: set && set.size > 0 ? [...set].sort() : null,
            keys: literals(strip(keyArg)),
            passed,
            noValues: !valuesArg,
            guarded: method !== "has" && isGuarded(node, holder.getText(), keyArg),
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  const schemaEnum = (name: string): string[] | null => {
    const sf = program.getSourceFile(schemaFile);
    if (!sf) return null;
    let found: string[] | null = null;
    const visit = (n: ts.Node) => {
      if (ts.isInterfaceDeclaration(n) && n.name.text === "components") {
        for (const m of n.members) {
          if (ts.isPropertySignature(m) && m.name.getText() === "schemas" && m.type && ts.isTypeLiteralNode(m.type)) {
            const entry = m.type.members.find((x) => ts.isPropertySignature(x) && x.name.getText().replace(/["']/g, "") === name);
            if (entry && ts.isPropertySignature(entry) && entry.type) {
              const type = checker.getTypeFromTypeNode(entry.type);
              const out: string[] = [];
              const walk = (t: ts.Type): boolean => (t.isStringLiteral() ? (out.push(t.value), true) : t.isUnion() ? t.types.every(walk) : false);
              found = walk(type) ? out : null;
            }
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return found;
  };

  return { uses, dynamicNamespaces, unresolved, schemaEnum };
}

