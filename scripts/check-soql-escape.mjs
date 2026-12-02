/**
 * @file Reject quoted SOQL interpolations that skip `escapeSoqlString`.
 * `yarn check:soql` runs this file and exits 1 when a quoted value is interpolated raw.
 * Tests import {@link soqlEscapeIssues}.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve('src');

/**
 * List every `.ts` file under a directory.
 * @param {string} dir Directory to walk.
 * @returns {string[]} Absolute paths.
 */
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

/**
 * True when the expression is a call to `escapeSoqlString`.
 * @param {import('typescript').Expression} expression
 * @returns {boolean}
 */
function isEscapeCall(expression) {
  return (
    ts.isCallExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === 'escapeSoqlString'
  );
}

/**
 * Remove parentheses, assertions, `satisfies`, and non-null operators.
 * @param {import('typescript').Expression} expression
 * @returns {import('typescript').Expression}
 */
function unwrap(expression) {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/**
 * Record identifiers in this scope whose initializer is `escapeSoqlString(...)` or another safe identifier.
 * Nested functions are skipped so their bindings stay local.
 * @param {import('typescript').Node} body Enclosing function or source file.
 * @param {Set<string>} safe Identifiers already known to be escaped. Updated in place.
 */
function collectSafeIdentifiers(body, safe) {
  const visit = (node) => {
    if (ts.isFunctionLike(node) && node !== body) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const value = unwrap(node.initializer);
      if (isEscapeCall(value) || (ts.isIdentifier(value) && safe.has(value.text))) {
        safe.add(node.name.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
}

/**
 * True when the expression is an `escapeSoqlString` call or a safe identifier.
 * @param {import('typescript').Expression} expression Interpolated value.
 * @param {ReadonlySet<string>} safe Identifiers collected by {@link collectSafeIdentifiers}.
 * @returns {boolean}
 */
function isSafeExpression(expression, safe) {
  const value = unwrap(expression);
  if (isEscapeCall(value)) return true;
  return ts.isIdentifier(value) && safe.has(value.text);
}

/**
 * Join the static parts of a template so SOQL keywords can be matched.
 * @param {import('typescript').TemplateExpression} template
 * @returns {string}
 */
function staticText(template) {
  return [template.head.text, ...template.templateSpans.map((span) => span.literal.text)].join(' ');
}

/**
 * True when the template's static text contains SELECT, FROM, or WHERE.
 * @param {import('typescript').TemplateExpression} template
 * @returns {boolean}
 */
function isSoqlTemplate(template) {
  return /\b(SELECT|FROM|WHERE)\b/i.test(staticText(template));
}

/**
 * True when the template is only a quoted interpolation: `'${value}'`.
 * @param {import('typescript').TemplateExpression} template
 * @returns {boolean}
 */
function isQuotedValue(template) {
  return (
    template.templateSpans.length === 1 && template.head.text === "'" && template.templateSpans[0].literal.text === "'"
  );
}

/**
 * Static text immediately before the interpolation at `index`.
 * @param {import('typescript').TemplateExpression} template
 * @param {number} index Span index.
 * @returns {string}
 */
function precedingText(template, index) {
  return index === 0 ? template.head.text : template.templateSpans[index - 1].literal.text;
}

/**
 * Nearest function, or the source file when the node is at the top level.
 * @param {import('typescript').Node} node
 * @returns {import('typescript').Node}
 */
function enclosingScope(node) {
  let current = node.parent;
  while (current) {
    if (ts.isFunctionLike(current) || ts.isSourceFile(current)) return current;
    current = current.parent;
  }
  return node.getSourceFile();
}

/**
 * Report quoted SOQL values that are not passed through `escapeSoqlString`.
 * A value is safe when it is that call, or a variable in the same function initialized from a safe value.
 * @param {string} filePath Path printed on each issue. The scan reads `text`, not this path.
 * @param {string} text TypeScript source.
 * @returns {string[]} Lines shaped `path:line: quoted SOQL value is not passed through escapeSoqlString (expression)`.
 */
export function soqlEscapeIssues(filePath, text) {
  const source = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const templates = [];
  const visit = (node) => {
    if (ts.isTemplateExpression(node) && (isSoqlTemplate(node) || isQuotedValue(node))) templates.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);

  const issues = [];
  for (const template of templates) {
    const safe = new Set();
    collectSafeIdentifiers(enclosingScope(template), safe);
    template.templateSpans.forEach((span, index) => {
      const before = precedingText(template, index);
      const after = span.literal.text;
      if (!before.endsWith("'") || !after.startsWith("'")) return;
      if (isSafeExpression(span.expression, safe)) return;
      const { line } = source.getLineAndCharacterOfPosition(span.expression.getStart(source));
      issues.push(
        `${path.relative(process.cwd(), filePath)}:${
          line + 1
        }: quoted SOQL value is not passed through escapeSoqlString (${span.expression.getText(source)})`
      );
    });
  }
  return issues;
}

const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  const issues = walk(root).flatMap((file) => soqlEscapeIssues(file, fs.readFileSync(file, 'utf8')));
  if (issues.length > 0) {
    console.error(issues.join('\n'));
    process.exit(1);
  }
}
