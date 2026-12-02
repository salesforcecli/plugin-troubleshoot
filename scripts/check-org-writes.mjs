/**
 * @file Reject Salesforce org writes under `src`.
 * `yarn check:org-writes` runs this file and exits 1 when a call creates, changes, or deletes org data.
 * Tests import {@link orgWriteIssues}.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve('src');

/** Methods that create, change, or delete org data, or that can carry an arbitrary HTTP write. */
const WRITE_METHODS = new Set([
  'create',
  'createJob',
  'del',
  'deploy',
  'destroy',
  'executeAnonymous',
  'hardDelete',
  'insert',
  'loadAndWaitForResults',
  'merge',
  'patch',
  'post',
  'put',
  'request',
  'requestDelete',
  'requestPatch',
  'requestPost',
  'requestPut',
  'sobject',
  'undelete',
  'update',
  'upsert',
]);

/** Roots and namespaces that reach the org. A lone local named metadata is not included. */
const ORG_ROOTS = new Set([
  'apex',
  'bulk',
  'bulk2',
  'conn',
  'connection',
  'getConnection',
  'metadata',
  'soap',
  'sobject',
  'tooling',
]);

/** Read methods that may stay on an otherwise write-capable namespace. */
const READ_METHODS = new Map([
  ['bulk', new Set(['query'])],
  ['bulk2', new Set(['query'])],
  ['tooling', new Set(['describe', 'describeGlobal', 'query', 'queryMore'])],
]);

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
 * Read the method name and receiver from a call target.
 * Property access (`receiver.method`) and string indexes (`receiver['method']`) both count.
 * @param {import('typescript').Expression} expression Call target.
 * @returns {{ name: string, receiver: import('typescript').Expression } | undefined}
 */
function callee(expression) {
  if (ts.isPropertyAccessExpression(expression)) {
    return { name: expression.name.text, receiver: expression.expression };
  }
  if (ts.isElementAccessExpression(expression)) {
    const argument = expression.argumentExpression;
    if (ts.isStringLiteral(argument) || ts.isNoSubstitutionTemplateLiteral(argument)) {
      return { name: argument.text, receiver: expression.expression };
    }
  }
  return undefined;
}

/**
 * Collect identifier and property names from a receiver, skipping call wrappers.
 * Names run from the method's receiver toward the root (`sobject`, then `connection`).
 * @param {import('typescript').Expression} node Receiver of a call.
 * @returns {string[]}
 */
function accessNames(node) {
  const names = [];
  let current = node;
  while (current) {
    if (ts.isIdentifier(current)) {
      names.push(current.text);
      break;
    }
    if (ts.isPropertyAccessExpression(current)) {
      names.push(current.name.text);
      current = current.expression;
      continue;
    }
    if (ts.isElementAccessExpression(current)) {
      const name = literalName(current.argumentExpression);
      if (name !== undefined) names.push(name);
      current = current.expression;
      continue;
    }
    if (
      ts.isCallExpression(current) ||
      ts.isParenthesizedExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current)
    ) {
      current = current.expression;
      continue;
    }
    break;
  }
  return names;
}

/**
 * Text of a string literal or a template with no substitutions.
 * @param {import('typescript').Expression | undefined} node Index or property expression.
 * @returns {string | undefined}
 */
function literalName(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return undefined;
}

/**
 * Namespaces that count as org access only together with a write, because the same names are used for local variables.
 */
const LOCAL_NAMESPACES = new Set(['apex', 'metadata', 'soap']);

/**
 * True when some name is an org root and not only a local namespace.
 * @param {string[]} names Names from {@link accessNames}.
 * @returns {boolean}
 */
function reachesOrg(names) {
  return names.some((name) => ORG_ROOTS.has(name) && !LOCAL_NAMESPACES.has(name));
}

/**
 * True when the call writes org data.
 * A write on `connection`, `conn`, `getConnection`, `bulk`, `bulk2`, `tooling`, or `sobject` counts.
 * `apex`, `metadata`, and `soap` count as `receiver.namespace.write()` or as a direct write such as `metadata.deploy()`.
 * Methods listed in {@link READ_METHODS} stay allowed. `Set#delete` and a local `metadata` variable do not count.
 * @param {import('typescript').Expression} expression Call target.
 * @returns {boolean}
 */
function isOrgWrite(expression) {
  const called = callee(expression);
  if (!called) return false;
  // Raw HTTP helpers can carry any verb, whatever the receiver is called, so they are rejected by name.
  if (/^request/.test(called.name)) return true;
  const names = accessNames(called.receiver);
  const directNamespace =
    names.length === 1 &&
    LOCAL_NAMESPACES.has(names[0]) &&
    (WRITE_METHODS.has(called.name) || called.name === 'delete');
  if (!reachesOrg(names) && !directNamespace) return false;
  if (directNamespace || WRITE_METHODS.has(called.name) || called.name === 'delete') return true;
  const allowed = READ_METHODS.get(names[0]);
  return allowed !== undefined && !allowed.has(called.name);
}

/** Files allowed to touch the raw `Connection` class. Everything else gets an `OrgReader`. */
const CONNECTION_FILES = new Set(['org-reader.ts', 'cpq-namespace.ts']);

/**
 * True when the node builds a raw connection with `new Connection(...)` or `Connection.create(...)`.
 * @param {import('typescript').Node} node Any node.
 * @returns {boolean}
 */
function createsConnection(node) {
  if (ts.isNewExpression(node)) return ts.isIdentifier(node.expression) && node.expression.text === 'Connection';
  if (!ts.isCallExpression(node)) return false;
  const called = callee(node.expression);
  return (
    called !== undefined &&
    called.name === 'create' &&
    ts.isIdentifier(called.receiver) &&
    called.receiver.text === 'Connection'
  );
}

/**
 * Report org write calls in one TypeScript file.
 * @param {string} filePath Path printed on each issue. The scan reads `text`, not this path.
 * @param {string} text TypeScript source.
 * @returns {string[]} Lines shaped `path:line: org write call (expression)`.
 */
export function orgWriteIssues(filePath, text) {
  const source = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const issues = [];
  const visit = (node) => {
    if (createsConnection(node) && !CONNECTION_FILES.has(path.basename(filePath))) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      issues.push(
        `${path.relative(process.cwd(), filePath)}:${
          line + 1
        }: raw Connection created outside org-reader or cpq-namespace`
      );
    }
    if (ts.isCallExpression(node) && isOrgWrite(node.expression)) {
      const { line } = source.getLineAndCharacterOfPosition(node.expression.getStart(source));
      issues.push(
        `${path.relative(process.cwd(), filePath)}:${line + 1}: org write call (${node.expression.getText(source)})`
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return issues;
}

const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  const issues = walk(root).flatMap((file) => orgWriteIssues(file, fs.readFileSync(file, 'utf8')));
  if (issues.length > 0) {
    console.error(issues.join('\n'));
    process.exit(1);
  }
}
