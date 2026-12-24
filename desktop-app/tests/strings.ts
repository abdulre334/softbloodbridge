import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** Finds every English text the interface can show, by reading the source the way the compiler does. */
const NAMES = new Set(['title', 'label', 'submit', 'done', 'description', 'hint', 'placeholder', 'text', 'note', 'short', 'header', 'search', 'name']);
const CALLS = new Set(['t', 'toast', 'label']);
const looksLikeText = (s: string) => /^[A-Z0-9"][^{}]*[a-z]/.test(s) && !/^[A-Z][A-Z_]+$/.test(s) && !/[/\\@]|^\+?\d|XXXX/.test(s);
export function interfaceStrings(root: string) {
  const found = new Map<string, string>();
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx$/.test(f));
  for (const f of files) {
    const source = ts.createSourceFile(f, readFileSync(path.join(root, f), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const take = (n: ts.Node) => {
      if (ts.isStringLiteralLike(n)) { if (looksLikeText(n.text)) found.set(n.text, f); }
      else if (ts.isConditionalExpression(n)) { take(n.whenTrue); take(n.whenFalse); }
      else if (ts.isBinaryExpression(n)) { take(n.left); take(n.right); }
      else if (ts.isParenthesizedExpression(n)) take(n.expression);
      else if (ts.isArrayLiteralExpression(n)) n.elements.forEach(take);
      else if (ts.isJsxExpression(n) && n.expression) take(n.expression);
    };
    const walk = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && CALLS.has(n.expression.text)) n.arguments.forEach(take);
      if (ts.isJsxAttribute(n) && n.initializer && NAMES.has(n.name.getText())) take(n.initializer);
      if (ts.isPropertyAssignment(n) && NAMES.has(n.name.getText())) take(n.initializer);
      if (ts.isJsxText(n)) { const s = n.text.trim(); if (looksLikeText(s)) found.set(s, f); }
      if (ts.isArrayLiteralExpression(n) && n.elements.length > 1 && ts.isStringLiteralLike(n.elements[0]!)) n.elements.forEach(take);
      if (ts.isJsxExpression(n) && n.expression && !ts.isStringLiteralLike(n.expression)) take(n.expression);
      ts.forEachChild(n, walk);
    };
    walk(source);
  }
  return found;
}
