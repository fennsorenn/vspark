#!/usr/bin/env node
/**
 * autoload: write the lists of annotated classes that registries and peers
 * consume, so a class registers itself by its decorator instead of by an
 * entry in a hand-kept list. JavaScript has no autoloading; this is the
 * build-time equivalent (Symfony-cache style): the generated files are
 * committed, and `check` fails when one is stale.
 *
 *   node scripts/autoload.mjs          write the generated files
 *   node scripts/autoload.mjs check    exit 1 if a generated file is stale
 *
 * A target names a decorator and the module it is imported from; every
 * exported class under the target's roots decorated with it (`@name(...)`,
 * `@name`, or `@ns.name(...)` through a namespace import) goes into the
 * target's output file, ordered by file path, then position in the file.
 * The decorator is matched by its import, not by its name alone. With `key`,
 * the decorator's argument at that position must be a string literal; keys
 * must be unique, and the output also exports their union type. With
 * `reexport`, it re-exports the classes too, so they can be imported by name
 * from the module that re-exports the generated file.
 *
 * Plan: dev-notes/plans/mesh-0.3-class-models.md.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** What gets generated. `from` is a bare module specifier or a
 *  repo-relative source file; `roots` and `out` are repo-relative. */
export const TARGETS = [
  {
    decorator: 'model',
    from: '@fennsorenn/mesh',
    roots: ['packages/shared/src'],
    out: 'packages/shared/src/models.autoload.generated.ts',
    exportName: 'AUTOLOADED_MODELS',
    key: { arg: 0, typeName: 'AutoloadedModelName' },
    reexport: true,
    what: 'mesh document types',
  },
  {
    decorator: 'stored',
    from: 'packages/backend/src/mesh/stored.ts',
    roots: ['packages/backend/src'],
    out: 'packages/backend/src/mesh/stored.autoload.generated.ts',
    exportName: 'AUTOLOADED_STORED',
    what: 'document types this server stores',
  },
];

const posix = (p) => p.split(sep).join('/');

function* sourceFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* sourceFiles(p);
    else if (
      /\.tsx?$/.test(e.name) &&
      !e.name.endsWith('.d.ts') &&
      !e.name.includes('.generated.')
    )
      yield p;
  }
}

/** Does import `spec` in `file` name the target's module? */
function importsFrom(spec, file, target, root) {
  if (!target.from.startsWith('packages/') && !target.from.startsWith('.'))
    return spec === target.from;
  if (!spec.startsWith('.')) return false;
  const want = resolve(root, target.from).replace(/\.tsx?$/, '');
  const got = resolve(dirname(file), spec).replace(/\.(js|ts|tsx)$/, '');
  return got === want;
}

/** The decorated classes of one file: `{ name, pos, key? }`. */
function scanFile(file, text, target, root) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const direct = new Set();
  const namespaces = new Set();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause) continue;
    if (st.importClause.isTypeOnly) continue;
    if (!importsFrom(st.moduleSpecifier.text, file, target, root)) continue;
    const b = st.importClause.namedBindings;
    if (b && ts.isNamespaceImport(b)) namespaces.add(b.name.text);
    else if (b)
      for (const el of b.elements)
        if (
          !el.isTypeOnly &&
          (el.propertyName ?? el.name).text === target.decorator
        )
          direct.add(el.name.text);
  }
  if (!direct.size && !namespaces.size) return [];
  const matches = (expr) => {
    const callee = ts.isCallExpression(expr) ? expr.expression : expr;
    if (ts.isIdentifier(callee)) return direct.has(callee.text);
    return (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      namespaces.has(callee.expression.text) &&
      callee.name.text === target.decorator
    );
  };
  const out = [];
  const where = (node) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    return `${posix(relative(root, file))}:${line + 1}`;
  };
  const visit = (node) => {
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      const dec = (ts.getDecorators(node) ?? []).find((d) =>
        matches(d.expression)
      );
      if (dec) {
        const exported =
          ts.isClassDeclaration(node) &&
          node.parent === sf &&
          node.name &&
          (ts.getModifiers(node) ?? []).some(
            (m) => m.kind === ts.SyntaxKind.ExportKeyword
          ) &&
          !(ts.getModifiers(node) ?? []).some(
            (m) => m.kind === ts.SyntaxKind.DefaultKeyword
          );
        if (!exported)
          throw new Error(
            `${where(node)}: a class decorated with @${target.decorator} must be a named, non-default export at the top level`
          );
        const entry = { name: node.name.text, pos: node.getStart(sf) };
        if (target.key) {
          const arg = ts.isCallExpression(dec.expression)
            ? dec.expression.arguments[target.key.arg]
            : undefined;
          if (!arg || !ts.isStringLiteralLike(arg))
            throw new Error(
              `${where(node)}: argument ${target.key.arg} of @${target.decorator} must be a string literal`
            );
          entry.key = arg.text;
        }
        out.push(entry);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** The source of one target's output file (unformatted). */
export function render(target, root = ROOT) {
  const found = [];
  for (const r of target.roots) {
    const dir = join(root, r);
    if (!existsSync(dir)) continue;
    for (const file of sourceFiles(dir)) {
      const text = readFileSync(file, 'utf8');
      if (!text.includes(target.decorator)) continue;
      for (const e of scanFile(file, text, target, root))
        found.push({ ...e, file: posix(relative(root, file)) });
    }
  }
  found.sort((a, b) =>
    a.file < b.file ? -1 : a.file > b.file ? 1 : a.pos - b.pos
  );
  if (target.key) {
    const seen = new Map();
    for (const e of found) {
      if (seen.has(e.key))
        throw new Error(
          `@${target.decorator}('${e.key}') is declared twice: ${seen.get(e.key)} and ${e.file}`
        );
      seen.set(e.key, e.file);
    }
  }
  // Two classes of one name in different files: the later one is aliased.
  const used = new Map();
  for (const e of found) {
    const n = used.get(e.name) ?? 0;
    used.set(e.name, n + 1);
    e.local = n ? `${e.name}_${n + 1}` : e.name;
  }
  const outDir = dirname(join(root, target.out));
  const byFile = new Map();
  for (const e of found) {
    if (!byFile.has(e.file)) byFile.set(e.file, []);
    byFile.get(e.file).push(e);
  }
  const lines = [
    `// Generated by scripts/autoload.mjs — do not edit.`,
    `// The ${target.what}: every exported class decorated with`,
    `// @${target.decorator} (from ${target.from})`,
    `// under ${target.roots.join(', ')}, ordered by file path.`,
    `// Run \`pnpm autoload\` after adding, moving or removing one;`,
    `// \`pnpm autoload:check\` fails when this file is stale.`,
  ];
  for (const [file, es] of byFile) {
    let spec = posix(relative(outDir, join(root, file))).replace(
      /\.tsx?$/,
      '.js'
    );
    if (!spec.startsWith('.')) spec = './' + spec;
    const names = es.map((e) =>
      e.local === e.name ? e.name : `${e.name} as ${e.local}`
    );
    lines.push(`import { ${names.join(', ')} } from '${spec}';`);
  }
  lines.push('');
  lines.push(
    `export const ${target.exportName} = [${found.map((e) => e.local).join(', ')}] as const;`
  );
  if (target.reexport) {
    lines.push('');
    lines.push(`export { ${found.map((e) => e.local).join(', ')} };`);
  }
  if (target.key) {
    lines.push('');
    lines.push(
      `export type ${target.key.typeName} = ${found.length ? found.map((e) => `'${e.key}'`).join(' | ') : 'never'};`
    );
  }
  return lines.join('\n') + '\n';
}

/** One target's output, formatted with the repo's Prettier config. */
export async function generate(target, root = ROOT) {
  const prettier = await import('prettier');
  const out = join(root, target.out);
  const config = (await prettier.resolveConfig(out)) ?? {};
  return prettier.format(render(target, root), { ...config, filepath: out });
}

async function main() {
  const mode = process.argv[2] ?? 'write';
  if (mode !== 'write' && mode !== 'check') {
    console.error('usage: node scripts/autoload.mjs [check]');
    process.exit(2);
  }
  const stale = [];
  let wrote = 0;
  for (const target of TARGETS) {
    const want = await generate(target);
    const path = join(ROOT, target.out);
    const have = existsSync(path) ? readFileSync(path, 'utf8') : null;
    if (have === want) continue;
    if (mode === 'check') stale.push(target.out);
    else {
      writeFileSync(path, want);
      wrote++;
    }
  }
  if (stale.length) {
    console.error(
      `[autoload] STALE: ${stale.join(', ')} — run \`pnpm autoload\` and commit the result`
    );
    process.exit(1);
  }
  console.log(
    mode === 'check'
      ? `[autoload] ${TARGETS.length} generated file(s) up to date`
      : `[autoload] ${wrote} written, ${TARGETS.length - wrote} unchanged`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => {
    console.error(`[autoload] ${e.message}`);
    process.exit(1);
  });
