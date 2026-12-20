import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(scriptDir, '..');
const sourceDir = path.join(frontendDir, 'src');
const localeDir = path.join(sourceDir, 'i18n', 'locales');
const reportFile = path.join(frontendDir, 'TRANSLATION_COVERAGE.md');
const translatableAttributes = new Set(['aria-label', 'placeholder', 'title', 'alt']);
const unchangedTerms = new Set(['LBI', 'INR', 'UPI', 'GST', 'MSME', 'KYC', 'EBITDA', 'PDF', 'AI']);

function normalize(value) {
  return value.replace(/\s+/g, ' ').trim();
}

function propertyName(node) {
  if (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) return node.name.text;
  return null;
}

async function readCatalog(locale) {
  const file = path.join(localeDir, `${locale}.ts`);
  const source = ts.createSourceFile(file, await readFile(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const entries = new Map();

  function visit(node) {
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.initializer)) {
      const key = propertyName(node);
      if (key) entries.set(key, node.initializer.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return entries;
}

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await collectFiles(file)));
    else if (/\.tsx?$/.test(entry.name)) files.push(file);
  }
  return files;
}

function trackText(value, file, strings) {
  const text = normalize(value);
  if (text.length < 2 || !/[A-Za-z]/.test(text)) return;
  const words = text.match(/[A-Za-z][A-Za-z0-9]*/g) ?? [];
  if (words.length && words.every((word) => unchangedTerms.has(word.toUpperCase()))) return;
  const occurrences = strings.get(text) ?? new Set();
  occurrences.add(path.relative(sourceDir, file).replaceAll(path.sep, '/'));
  strings.set(text, occurrences);
}

const [en, te, hi] = await Promise.all(['en', 'te', 'hi'].map(readCatalog));
const strings = new Map();
for (const file of await collectFiles(sourceDir)) {
  const text = await readFile(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  function visit(node) {
    if (ts.isJsxText(node)) trackText(node.text, file, strings);
    if (
      ts.isJsxAttribute(node) &&
      translatableAttributes.has(node.name.getText(source)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    ) {
      trackText(node.initializer.text, file, strings);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

const missing = [...strings.entries()]
  .filter(([phrase]) => !en.has(phrase) || !te.has(phrase) || !hi.has(phrase))
  .sort(([left], [right]) => left.localeCompare(right));
const covered = strings.size - missing.length;
const percent = strings.size === 0 ? 100 : ((covered / strings.size) * 100).toFixed(1);
const lines = [
  '# Frontend Translation Coverage',
  '',
  `Generated: ${new Date().toISOString()}`,
  '',
  '## Static interface string coverage',
  '',
  `- Scanned source files: ${ (await collectFiles(sourceDir)).length }`,
  `- Unique JSX text and accessibility/form labels: ${strings.size}`,
  `- Present in English, Telugu, and Hindi catalogs: ${covered}`,
  `- Missing one or more catalog entries: ${missing.length}`,
  `- Full static-string catalog coverage: ${percent}%`,
  '',
  'The scanner checks JSX text and the `aria-label`, `placeholder`, `title`, and `alt` attributes. Dynamic API/database content, AI-generated text, composed JSX fragments, runtime validation strings, and strings assigned through JavaScript expressions require runtime or backend review and are not included in this static count. Catalog fallback displays English for missing entries.',
  '',
  '## Untranslated or partially translated static strings',
  '',
];

if (missing.length === 0) {
  lines.push('No missing catalog entries were detected.');
} else {
  lines.push('| English source text | Source file(s) | Missing from |', '| --- | --- | --- |');
  for (const [phrase, files] of missing) {
    const absent = [
      !en.has(phrase) && 'en',
      !te.has(phrase) && 'te',
      !hi.has(phrase) && 'hi',
    ]
      .filter(Boolean)
      .join(', ');
    lines.push(
      `| ${phrase.replaceAll('|', '\\|')} | ${[...files].join('<br>')} | ${absent} |`,
    );
  }
}

await writeFile(reportFile, `${lines.join('\n')}\n`, 'utf8');
