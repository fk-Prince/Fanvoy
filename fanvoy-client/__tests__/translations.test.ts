/**
 * @jest-environment node
 *
 * Reads the source files, without running them, and fails when text, direction, color or import rules are broken.
 */
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';

const ROOT = join(__dirname, '..');
const LOCALES = 'src/i18n/locales/';
const UI = /^src\/(app|features|components)\//;
/** Stands for a part of a key that cannot be read from the source. */
const UNKNOWN = '\0';

type Text = { ns: string; key: string; text: string; at: string };
type Call = { ns: string; keys: string[]; passed: Set<string> | null; at: string };

const at = (node: ts.Node): string => {
  const file = node.getSourceFile();
  return `${file.fileName}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
};

const parse = (fileName: string, code: string) =>
  ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

function visit(node: ts.Node, see: (node: ts.Node) => void): void {
  see(node);
  ts.forEachChild(node, (child) => visit(child, see));
}

function unwrap(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)
    ? unwrap(node.expression) : node;
}

const nameOf = (name: ts.Node): string | null =>
  ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ? name.text : null;

const sources = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
  .map((name) => `src/${name.replaceAll('\\', '/')}`)
  .filter((name) => /\.tsx?$/.test(name))
  .sort()
  .map((name) => parse(name, readFileSync(join(ROOT, name), 'utf8')));
const code = sources.filter((file) => !file.fileName.startsWith(LOCALES));
const ui = code.filter((file) => UI.test(file.fileName));

// ---------- Hard-coded text ----------

const TEXT_NAMES = new Set([
  'label', 'title', 'body', 'placeholder', 'hint', 'accessibilityLabel', 'accessibilityHint', 'detail', 'message',
]);
const hasLetters = (text: string) => /\p{L}/u.test(text);

/** Every written text an expression can turn into. Arguments of calls and comparisons are not visible text. */
function writtenTexts(input: ts.Expression): ts.Node[] {
  const node = unwrap(input);
  if (ts.isStringLiteralLike(node)) return hasLetters(node.text) ? [node] : [];
  if (ts.isTemplateExpression(node)) {
    const own = [node.head, ...node.templateSpans.map((span) => span.literal)].some((part) => hasLetters(part.text));
    return own ? [node] : node.templateSpans.flatMap((span) => writtenTexts(span.expression));
  }
  if (ts.isConditionalExpression(node)) return [...writtenTexts(node.whenTrue), ...writtenTexts(node.whenFalse)];
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(writtenTexts);
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) return writtenTexts(node.expression.expression);
  if (ts.isPropertyAccessExpression(node)) return [];
  if (ts.isBinaryExpression(node)) {
    const kind = node.operatorToken.kind;
    if (kind === ts.SyntaxKind.AmpersandAmpersandToken) return writtenTexts(node.right);
    if (kind === ts.SyntaxKind.BarBarToken || kind === ts.SyntaxKind.QuestionQuestionToken || kind === ts.SyntaxKind.PlusToken) {
      return [...writtenTexts(node.left), ...writtenTexts(node.right)];
    }
  }
  return [];
}

function hardCodedText(file: ts.SourceFile): string[] {
  const found = new Set<ts.Node>();
  const add = (value: ts.Expression | undefined) => value && writtenTexts(value).forEach((node) => found.add(node));
  visit(file, (node) => {
    if (ts.isJsxText(node) && hasLetters(node.text)) found.add(node);
    else if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) add(node.expression);
    else if (ts.isJsxAttribute(node) && TEXT_NAMES.has(node.name.getText())) {
      const value = node.initializer;
      if (value) add(ts.isJsxExpression(value) ? value.expression : ts.isStringLiteral(value) ? value : undefined);
    } else if ((ts.isPropertyAssignment(node) || ts.isBindingElement(node)) && TEXT_NAMES.has(nameOf(node.name) ?? '')) {
      add(node.initializer);
    } else if (ts.isCallExpression(node) && /\.announceForAccessibility$/.test(node.expression.getText())) add(node.arguments[0]);
  });
  return [...found].map((node) => {
    // The text of a JSX node starts at the line break before its first word.
    const lead = ts.isJsxText(node) ? node.text.length - node.text.trimStart().length : 0;
    const line = node.getSourceFile().getLineAndCharacterOfPosition(node.getStart() + lead).line + 1;
    return `${file.fileName}:${line} ${node.getText().trim()}`;
  });
}

// ---------- Translation files ----------

function readTexts(file: ts.SourceFile): Text[] {
  const ns = file.fileName.replace(/^.*\/|\.ts$/g, '');
  const texts: Text[] = [];
  const read = (input: ts.Expression, path: string[]) => {
    const node = unwrap(input);
    if (ts.isStringLiteralLike(node)) texts.push({ ns, key: path.join('.'), text: node.text, at: at(node) });
    else if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        const name = property.name && nameOf(property.name);
        if (!ts.isPropertyAssignment(property) || !name) throw new Error(`${at(property)} Write translations as plain "key: 'text'" pairs.`);
        read(property.initializer, [...path, name]);
      }
    } else throw new Error(`${at(node)} Write translations as plain texts, so that they can be checked and translated.`);
  };
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) if (nameOf(name) === ns && initializer) read(initializer, []);
  }
  return texts;
}

const texts = sources
  .filter((file) => file.fileName.startsWith(`${LOCALES}en/`) && !file.fileName.endsWith('/index.ts'))
  .flatMap(readTexts);

const PLURAL = /_(zero|one|two|few|many|other)$/;
const baseKey = (key: string) => key.replace(PLURAL, '');
const familyId = (text: Text) => `${text.ns}:${baseKey(text.key)}`;

/** Plural forms count as one text. */
function group(all: Text[]): Map<string, Text[]> {
  const families = new Map<string, Text[]>();
  for (const text of all) families.set(familyId(text), [...(families.get(familyId(text)) ?? []), text]);
  return families;
}
const families = group(texts);

const pluralsWithoutOther = (all: Map<string, Text[]>) => [...all]
  .filter(([, forms]) => forms.some((form) => PLURAL.test(form.key)) && !forms.some((form) => form.key.endsWith('_other')))
  .map(([key, [first]]) => `${first?.at} ${key} has no _other form`);

// ---------- Calls to t() ----------

/** Lists such as `NEEDS`, and the values the data models allow for a property such as `verification`. */
const lists = new Map<string, string[]>();
const modelValues = new Map<string, string[] | null>();
const stringList = (input: ts.Expression): string[] | null => {
  const node = unwrap(input);
  if (ts.isIdentifier(node)) return lists.get(node.text) ?? null;
  if (!ts.isArrayLiteralExpression(node) || !node.elements.length) return null;
  const values = node.elements.map((element) => (ts.isStringLiteralLike(element) ? element.text : null));
  return values.every((value) => value !== null) ? values : null;
};
const listName = (file: ts.SourceFile, name: string) => `${file.fileName}#${name}`;
for (const file of code) {
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const isShared = statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
    for (const { name, initializer } of statement.declarationList.declarations) {
      const values = ts.isIdentifier(name) && initializer ? stringList(initializer) : null;
      if (values && ts.isIdentifier(name)) lists.set(isShared ? name.text : listName(file, name.text), values);
    }
  }
}
for (const file of code.filter((source) => source.fileName === 'src/domain/models.ts')) {
  visit(file, (node) => {
    if (!ts.isCallExpression(node) || node.expression.getText() !== 'z.enum' || !node.arguments[0]) return;
    let property: ts.Node = node;
    while (property.parent && (ts.isPropertyAccessExpression(property.parent) || ts.isCallExpression(property.parent))) property = property.parent;
    if (!ts.isPropertyAssignment(property.parent)) return;
    const name = nameOf(property.parent.name) ?? '';
    // A name used for two different lists says nothing.
    modelValues.set(name, modelValues.has(name) ? null : stringList(node.arguments[0]));
  });
}

function unionValues(type: ts.TypeNode | undefined): string[] | null {
  if (!type) return null;
  const members = ts.isUnionTypeNode(type) ? type.types : [type];
  const values = members.map((member) =>
    (ts.isLiteralTypeNode(member) && ts.isStringLiteral(member.literal) ? member.literal.text : null));
  return values.every((value) => value !== null) ? values : null;
}

/** The type written for a parameter, also when it is taken out of a props object. */
function parameterType(parameter: ts.ParameterDeclaration, name: string): ts.TypeNode | undefined | null {
  if (ts.isIdentifier(parameter.name)) return parameter.name.text === name ? parameter.type : null;
  if (!ts.isObjectBindingPattern(parameter.name)) return null;
  const element = parameter.name.elements.find((item) => nameOf(item.name) === name);
  if (!element) return null;
  const property = nameOf(element.propertyName ?? element.name);
  const type = parameter.type;
  const member = type && ts.isTypeLiteralNode(type) ? type.members.find((item) => item.name && nameOf(item.name) === property) : undefined;
  return member && ts.isPropertySignature(member) ? member.type : undefined;
}

function identifierValues(node: ts.Identifier): string[] {
  for (let scope: ts.Node = node.parent; scope; scope = scope.parent) {
    if (!ts.isFunctionLike(scope)) continue;
    for (const parameter of scope.parameters) {
      const type = parameterType(parameter, node.text);
      if (type === null) continue;
      const call = scope.parent;
      if (scope.parameters[0] === parameter && ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression)
        && call.expression.name.text === 'map') {
        const list = unwrap(call.expression.expression);
        const own = ts.isIdentifier(list) ? lists.get(listName(list.getSourceFile(), list.text)) : undefined;
        const values = own ?? stringList(list);
        if (values) return values;
      }
      return unionValues(type) ?? modelValues.get(node.text) ?? [UNKNOWN];
    }
  }
  return modelValues.get(node.text) ?? [UNKNOWN];
}

/** Every string an expression can be, with UNKNOWN for the parts only known when the app runs. */
function possibleStrings(input: ts.Expression): string[] {
  const node = unwrap(input);
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isConditionalExpression(node)) return [...possibleStrings(node.whenTrue), ...possibleStrings(node.whenFalse)];
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce(
      (starts, span) => starts.flatMap((start) => possibleStrings(span.expression).map((value) => start + value + span.literal.text)),
      [node.head.text],
    );
  }
  if (ts.isIdentifier(node)) return identifierValues(node);
  if (ts.isPropertyAccessExpression(node)) return modelValues.get(node.name.text) ?? [UNKNOWN];
  return [UNKNOWN];
}

const firstNamespace = (node: ts.Node | undefined): string => {
  if (!node) return 'common';
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isLiteralTypeNode(node)) return firstNamespace(node.literal);
  if (ts.isArrayLiteralExpression(node) || ts.isTupleTypeNode(node)) return firstNamespace(node.elements[0]);
  return UNKNOWN;
};

const isTranslationType = (type: ts.TypeNode | null | undefined): type is ts.TypeReferenceNode =>
  !!type && ts.isTypeReferenceNode(type) && type.typeName.getText() === 'TFunction';

/** The namespace of each `t` in a file, by the function it belongs to. */
function translators(file: ts.SourceFile): Map<ts.Node, Map<string, string>> {
  const found = new Map<ts.Node, Map<string, string>>();
  const add = (scope: ts.Node, name: string, ns: string) => found.set(scope, (found.get(scope) ?? new Map<string, string>()).set(name, ns));
  visit(file, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer
      && ts.isCallExpression(node.initializer) && node.initializer.expression.getText() === 'useTranslation') {
      const element = node.name.elements.find((item) => nameOf(item.propertyName ?? item.name) === 't');
      const name = element && nameOf(element.name);
      if (name) add(ts.findAncestor(node, ts.isFunctionLike) ?? file, name, firstNamespace(node.initializer.arguments[0]));
    }
    if (!ts.isFunctionLike(node)) return;
    for (const parameter of node.parameters) {
      const names = ts.isObjectBindingPattern(parameter.name) ? parameter.name.elements.map((item) => nameOf(item.name)) : [nameOf(parameter.name)];
      for (const name of names) {
        const type = name ? parameterType(parameter, name) : null;
        if (name && isTranslationType(type)) add(node, name, firstNamespace(type.typeArguments?.[0]));
      }
    }
  });
  return found;
}

function passedNames(options: ts.Expression | undefined): Set<string> | null {
  if (!options) return new Set();
  const node = unwrap(options);
  if (!ts.isObjectLiteralExpression(node) || node.properties.some(ts.isSpreadAssignment)) return null;
  return new Set(node.properties.map((property) => (property.name && nameOf(property.name)) ?? ''));
}

function translationCalls(file: ts.SourceFile): { calls: Call[]; unclear: string[] } {
  const known = translators(file);
  const calls: Call[] = [];
  const unclear: string[] = [];
  visit(file, (node) => {
    if (!ts.isCallExpression(node) || !node.arguments[0]) return;
    const callee = node.expression;
    let own: string | undefined;
    if (ts.isIdentifier(callee)) {
      for (let scope: ts.Node = node; scope && own === undefined; scope = scope.parent) own = known.get(scope)?.get(callee.text);
      if (own === undefined && callee.text !== 't') return;
    } else if (ts.isPropertyAccessExpression(callee) && callee.name.text === 't') own = 'common';
    else return;
    if (own === undefined || own === UNKNOWN) {
      unclear.push(`${at(node)} The namespace of ${callee.getText()}() can’t be read from the source`);
      return;
    }
    let possible = possibleStrings(node.arguments[0]);
    if (possible.includes(UNKNOWN)) {
      // The key comes from somewhere else in the file, so any text there that is a key may be the one.
      const written: string[] = [];
      visit(file, (item) => { if (ts.isStringLiteralLike(item)) written.push(item.text); });
      possible = [...possible.filter((key) => key !== UNKNOWN), ...written.filter((key) => families.has(key.includes(':') ? key : `${own}:${key}`))];
    }
    const byNamespace = new Map<string, string[]>();
    for (const key of possible) {
      const [ns, rest] = key.includes(':') ? [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)] : [own, key];
      byNamespace.set(ns, [...(byNamespace.get(ns) ?? []), rest]);
    }
    const passed = passedNames(node.arguments[1]);
    for (const [ns, keys] of byNamespace) calls.push({ ns, keys, passed, at: at(node) });
  });
  return { calls, unclear };
}

const matching = (all: Map<string, Text[]>, ns: string, key: string): string[] => {
  const id = `${ns}:${key}`;
  if (!key.includes(UNKNOWN)) {
    const plain = id.replace(PLURAL, '');
    return all.has(id) ? [id] : all.has(plain) ? [plain] : [];
  }
  const pattern = new RegExp(`^${id.split(UNKNOWN).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^.:]+')}$`);
  return [...all.keys()].filter((candidate) => pattern.test(candidate));
};

function checkCalls(calls: Call[], all: Map<string, Text[]>): { unused: string[]; missing: string[] } {
  const used = new Set<string>();
  const missing: string[] = [];
  for (const { ns, keys, passed, at: place } of calls) {
    const exact = keys.flatMap((key) => matching(all, ns, key).map((id) => ({ id, sure: !key.includes(UNKNOWN) })));
    // A guess from the data models that fits no text was a wrong guess: accept any key of that shape.
    const guess = keys[0] ?? '';
    const found = exact.length || keys.length < 2 ? exact : [...all.keys()]
      .filter((id) => id.startsWith(`${ns}:${guess.slice(0, guess.lastIndexOf('.') + 1)}`)).map((id) => ({ id, sure: false }));
    for (const { id, sure } of found) {
      used.add(id);
      if (!passed || !sure) continue;
      const forms = all.get(id) ?? [];
      const needed = new Set(forms.flatMap((form) => [...form.text.matchAll(/\{\{-?\s*([\w.]+)/g)].map((match) => match[1] ?? '')));
      if (forms.some((form) => PLURAL.test(form.key))) needed.add('count');
      for (const name of needed) if (!passed.has(name)) missing.push(`${place} ${id} needs {{${name}}}, written at ${forms[0]?.at}`);
    }
  }
  const unused = [...all].filter(([id]) => !used.has(id)).map(([id, [first]]) => `${first?.at} ${id}`);
  return { unused, missing: [...new Set(missing)] };
}

// ---------- Direction, color and imports ----------

const SIDE = /^(left|right|(margin|padding)(Left|Right)|border(Left|Right)(Width|Color|Style)?|border(Top|Bottom)(Left|Right)Radius)$/;
/** Touch areas have no start and end in React Native. */
const SIDES_ALLOWED = /^(hitSlop|pressRetentionOffset)$/;

function fixedSides(file: ts.SourceFile): string[] {
  const found: string[] = [];
  visit(file, (node) => {
    const isPair = ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isJsxAttribute(node);
    if (!isPair) return;
    const name = nameOf(node.name) ?? '';
    const isTouchArea = ts.findAncestor(node, (parent) =>
      (ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent)) && SIDES_ALLOWED.test(nameOf(parent.name) ?? ''));
    if (SIDE.test(name) && !isTouchArea) found.push(`${at(node)} ${name}`);
    if (name === 'textAlign' && ts.isPropertyAssignment(node)) {
      const values = possibleStrings(node.initializer).filter((value) => value === 'left' || value === 'right');
      for (const value of values) found.push(`${at(node)} textAlign: '${value}'`);
    }
  });
  return found;
}

const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z])/i;

function hexColors(file: ts.SourceFile): string[] {
  const found: string[] = [];
  visit(file, (node) => {
    const isText = ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
    const color = isText && HEX.exec(node.text)?.[0];
    if (color) found.push(`${at(node)} ${color}`);
  });
  return found;
}

function sampleImports(file: ts.SourceFile): string[] {
  const found: string[] = [];
  visit(file, (node) => {
    const isModule = ts.isStringLiteral(node) && (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent)
      || (ts.isLiteralTypeNode(node.parent) && ts.isImportTypeNode(node.parent.parent))
      || (ts.isCallExpression(node.parent) && /^(import|require)$/.test(node.parent.expression.getText())));
    if (isModule && /(^@|\.\.)\/services\/sample(\/|$)/.test(node.text)) found.push(`${at(node)} ${node.text}`);
  });
  return found;
}

// ---------- The rules ----------

function expectNone(found: string[], advice: string): void {
  if (found.length) throw new Error(`${advice}\n${found.map((line) => `  ${line}`).join('\n')}`);
}

const results = code.map(translationCalls);
const checked = checkCalls(results.flatMap((result) => result.calls), families);

test('visible text comes from the translation files', () => {
  expectNone(ui.flatMap(hardCodedText), 'Move this text to src/i18n/locales/en and show it with t():');
});

test('every translation is used', () => {
  expect(texts.length).toBeGreaterThan(0);
  expectNone(results.flatMap((result) => result.unclear), 'Use useTranslation(\'<ns>\') or a parameter of type TFunction<\'<ns>\'>:');
  expectNone(checked.unused, 'Nothing uses these texts. Use them or remove them:');
});

test('every placeholder gets a value', () => {
  expectNone(checked.missing, 'Pass these values to t():');
});

test('every plural has an _other form', () => {
  expectNone(pluralsWithoutOther(families), 'Add the _other form, which most numbers and languages use:');
});

test('layouts use start and end, so they mirror for right-to-left languages', () => {
  expectNone(ui.flatMap(fixedSides), 'Use start and end in place of left and right:');
});

test('colors come from the theme', () => {
  expectNone(sources.filter((file) => !file.fileName.startsWith('src/theme/')).flatMap(hexColors), 'Use a color from src/theme:');
});

test('screens never import sample data', () => {
  expectNone(ui.flatMap(sampleImports), 'Read data through src/hooks/queries.ts:');
});

test('the checks notice broken rules', () => {
  const bad = parse('src/features/Bad.tsx', `
    import { seed } from '@/services/sample/seed';
    function Bad({ kind }: { kind: 'a' | 'b' }) {
      const { t } = useTranslation(['bad', 'common']);
      return <Row title={open ? 'Open' : t('x')} style={{ left: 0, textAlign: 'right', color: '#ff0000' }} hitSlop={{ left: 8 }}>
        Hello {'there'} · 12 {t(\`k.\${kind}\`)} {t('hi')} {t('n', { count: 1 })}
      </Row>;
    }`);
  const locale = parse(`${LOCALES}en/bad.ts`, `export const bad = {
    x: 'X', hi: 'Hi {{name}}', n_one: '{{count}} of {{total}}', k: { a: 'A', b: 'B', c: 'C' },
  } as const;`);
  const all = group(readTexts(locale));
  const { unused, missing } = checkCalls(translationCalls(bad).calls, all);

  expect(hardCodedText(bad)).toEqual([
    'src/features/Bad.tsx:5 \'Open\'', 'src/features/Bad.tsx:6 Hello', 'src/features/Bad.tsx:6 \'there\'',
  ]);
  expect(unused).toEqual([`${LOCALES}en/bad.ts:2 bad:k.c`]);
  expect(missing.map((line) => line.split(',')[0])).toEqual([
    'src/features/Bad.tsx:6 bad:hi needs {{name}}', 'src/features/Bad.tsx:6 bad:n needs {{total}}',
  ]);
  expect(pluralsWithoutOther(all)).toHaveLength(1);
  expect(fixedSides(bad)).toEqual(['src/features/Bad.tsx:5 left', 'src/features/Bad.tsx:5 textAlign: \'right\'']);
  expect(hexColors(bad)).toEqual(['src/features/Bad.tsx:5 #ff0000']);
  expect(sampleImports(bad)).toHaveLength(1);
});
