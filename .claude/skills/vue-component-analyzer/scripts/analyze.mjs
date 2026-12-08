#!/usr/bin/env node
// Static analyzer for Vue 3 Single File Components.
// Collects objective metrics and pattern hits so the model can focus on judgment.
// No dependencies: regex/heuristic based. Findings are *candidates*, verify before reporting.
//
// Usage: node analyze.mjs <file-or-dir> [more paths...] [--json] [--min-dup 6]
//   default output: compact markdown summary; --json prints full machine-readable data.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const minDupIdx = args.indexOf('--min-dup');
const MIN_DUP = minDupIdx >= 0 ? parseInt(args[minDupIdx + 1], 10) : 6;
const targets = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--min-dup');
if (targets.length === 0) targets.push('.');

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'coverage', '.nuxt', '.output']);

function collect(p, out = []) {
  if (!fs.existsSync(p)) { console.error(`Path not found: ${p}`); return out; }
  const st = fs.statSync(p);
  if (st.isFile()) { if (p.endsWith('.vue')) out.push(p); return out; }
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    if (e.isDirectory() && SKIP_DIRS.has(e.name)) continue;
    collect(path.join(p, e.name), out);
  }
  return out;
}

// Return {content, startLine} for the first top-level block of the given tag.
function block(src, tag, attrFilter) {
  const re = new RegExp(`<${tag}(\\s[^>]*)?>`, 'g');
  let m;
  while ((m = re.exec(src))) {
    const attrs = m[1] || '';
    if (attrFilter && !attrFilter(attrs)) continue;
    const start = m.index + m[0].length;
    // template blocks can nest <template>; find the matching close by depth.
    let depth = 1, i = start;
    const openRe = new RegExp(`<${tag}(\\s[^>]*)?>|</${tag}>`, 'g');
    openRe.lastIndex = start;
    let t;
    while ((t = openRe.exec(src))) {
      if (t[0].startsWith('</')) depth--; else if (tag === 'template') depth++;
      if (depth === 0) { i = t.index; break; }
    }
    if (tag !== 'template') i = src.indexOf(`</${tag}>`, start);
    return { content: src.slice(start, i), startLine: src.slice(0, start).split('\n').length, attrs };
  }
  return null;
}

const count = (s, re) => (s.match(re) || []).length;

// Yield the argument text of each computed(...) call, matched by paren depth.
function* computedBodies(sc) {
  for (const m of sc.matchAll(/\bcomputed\s*\(/g)) {
    let depth = 1, i = m.index + m[0].length;
    const start = i;
    for (; i < sc.length && depth > 0; i++) {
      const ch = sc[i];
      if (ch === '/' && sc[i + 1] === '/') { i = sc.indexOf('\n', i); if (i < 0) break; continue; }
      if (ch === '/' && sc[i + 1] === '*') { i = sc.indexOf('*/', i) + 1; if (i <= 0) break; continue; }
      if (ch === '(') depth++; else if (ch === ')') depth--;
      else if (ch === '"' || ch === "'" || ch === '`') { const q = ch; i++; while (i < sc.length && sc[i] !== q) { if (sc[i] === '\\') i++; i++; } }
    }
    yield { body: sc.slice(start, i - 1), index: m.index };
  }
}
const lineOf = (blk, idx) => blk.startLine + blk.content.slice(0, idx).split('\n').length - 1;

function analyzeFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  const tpl = block(src, 'template');
  const script = block(src, 'script', a => /setup/.test(a)) || block(src, 'script');
  const allScripts = [...src.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[2]).join('\n');
  const style = block(src, 'style');
  const T = tpl?.content || '';
  const S = allScripts;
  const findings = [];
  const add = (rule, severity, line, detail) => findings.push({ rule, severity, line, detail });

  // --- API style ---
  let apiStyle = 'unknown';
  if (script && /\bsetup\b/.test(script.attrs)) apiStyle = 'script-setup';
  else if (/\bsetup\s*\(/.test(S)) apiStyle = 'setup()-function';
  else if (/\b(data|methods)\s*\(?\)?\s*[:{]/.test(S)) apiStyle = 'options-api';

  const metrics = {
    lines: src.split('\n').length,
    templateLines: T ? T.split('\n').length : 0,
    scriptLines: S ? S.split('\n').length : 0,
    styleLines: style ? style.content.split('\n').length : 0,
    styleScoped: style ? /scoped/.test(style.attrs) : null,
    apiStyle,
    refs: count(S, /\bref\s*\(/g),
    reactives: count(S, /\breactive\s*\(/g),
    shallowRefs: count(S, /\bshallowRef\s*\(/g),
    computeds: count(S, /\bcomputed\s*\(/g),
    watches: count(S, /\bwatch\s*\(/g),
    watchEffects: count(S, /\bwatchEffect\s*\(/g),
    functions: count(S, /(?:^|\n)\s*(?:const|let)\s+\w+\s*=\s*(?:async\s*)?\([^)]*\)\s*=>|(?:^|\n)\s*(?:async\s+)?function\s+\w+/g),
    vFor: count(T, /\sv-for=/g),
    inlineSvgs: count(T, /<svg[\s>]/g),
    childComponents: new Set([...T.matchAll(/<([A-Z][A-Za-z0-9]+)[\s/>]/g)].map(m => m[1])).size,
    imports: count(S, /^\s*import\s/gm),
  };

  // --- Size / responsibility ---
  if (metrics.lines > 400) add('large-component', metrics.lines > 700 ? 'high' : 'medium', 1,
    `${metrics.lines} lines (template ${metrics.templateLines}, script ${metrics.scriptLines}, style ${metrics.styleLines})`);
  if (metrics.templateLines > 200) add('large-template', 'medium', tpl.startLine, `${metrics.templateLines} template lines - look for extractable sections`);
  if (metrics.computeds + metrics.refs + metrics.watches > 25) add('many-reactive-units', 'medium', script?.startLine || 1,
    `${metrics.refs} refs, ${metrics.computeds} computed, ${metrics.watches} watch - consider a composable`);
  if (metrics.inlineSvgs >= 3) add('inline-svg-icons', 'low', tpl.startLine, `${metrics.inlineSvgs} inline <svg> elements - candidate for an icon component`);
  if (apiStyle === 'setup()-function') add('setup-function-style', 'low', script?.startLine || 1, 'uses setup() with return object; <script setup> is less boilerplate (consistency, not perf)');
  if (apiStyle === 'options-api') add('options-api', 'low', script?.startLine || 1, 'Options API - harder to extract logic into composables');

  // --- Template: v-for ---
  if (tpl) {
    // Grab each opening tag that contains v-for, possibly multi-line.
    for (const m of T.matchAll(/<([\w-]+)((?:\s+[^>]*?)?)\sv-for="([^"]+)"([^>]*)>/g)) {
      const full = m[0];
      const expr = m[3];
      const line = lineOf(tpl, m.index);
      const keyM = full.match(/:key="([^"]+)"/);
      const [, alias = '', source = ''] = expr.match(/^\s*\(?([^)]*?)\)?\s+(?:in|of)\s+(.+)$/) || [];
      const idxName = alias.split(',')[1]?.trim();
      if (!keyM) add('v-for-missing-key', 'high', line, `v-for="${expr}" has no :key`);
      else if (idxName && keyM[1].trim() === idxName) add('v-for-index-key', 'medium', line, `:key="${keyM[1]}" uses the loop index`);
      if (/\sv-if=/.test(full)) add('v-for-with-v-if', 'high', line, 'v-if on the same element as v-for - filter in a computed instead');
      if (/\w\s*\(/.test(source)) add('v-for-function-source', 'medium', line, `iterates over "${source.trim()}" - function call re-runs on every render; use a computed`);
      else if (/\.(filter|map|sort|slice|reverse)\s*\(/.test(source)) add('v-for-inline-transform', 'medium', line, `inline transform in source "${source.trim()}"`);
    }
    // Method calls in interpolations / bindings (re-evaluated each render).
    const calls = new Map();
    for (const m of T.matchAll(/(?:\{\{|="|:\w[\w-]*=")[^}"]*?\b([a-z]\w*)\(/g)) {
      const name = m[1];
      if (['t', '$t', 'emit', '$emit', 'String', 'Number', 'parseInt', 'parseFloat', 'toLocaleString', 'toFixed', 'push', 'close'].includes(name)) continue;
      const e = calls.get(name) || { count: 0, line: lineOf(tpl, m.index) };
      e.count++; calls.set(name, e);
    }
    for (const [name, e] of calls) {
      // Skip event handlers: only flag if function looks like a getter/formatter.
      if (/^(handle|on|toggle|open|select|submit|set|go|navigate|show|hide|remove|delete|add|save|cancel|apply|clear|reset|update)/i.test(name)) continue;
      // Single calls to plain getters/formatters are normal; flag repeats, or any call to
      // something whose name suggests it scans a collection.
      if (e.count >= 3 || (e.count >= 2 && /^(get|compute|calc)/i.test(name)) || /^(filter|sort|find|count|sum|total|group)|By[A-Z]/.test(name))
        add('template-method-call', e.count >= 3 ? 'medium' : 'low', e.line, `${name}() called ${e.count}x in template - if it derives data from reactive state, make it a computed`);
    }
    // Deep nesting
    let depth = 0, maxDepth = 0;
    for (const m of T.matchAll(/<\/?([a-zA-Z][\w-]*)[^>]*?(\/?)>/g)) {
      if (m[0].startsWith('</')) depth--; else if (!m[2] && !/^(input|img|br|hr|path|circle|rect|line|polyline|meta)$/i.test(m[1])) { depth++; maxDepth = Math.max(maxDepth, depth); }
    }
    metrics.maxTemplateDepth = maxDepth;
    if (maxDepth > 12) add('deep-template-nesting', 'low', tpl.startLine, `max element nesting ${maxDepth}`);
    // Long inline expressions
    for (const m of T.matchAll(/\{\{([^}]{90,})\}\}/g)) add('long-template-expression', 'low', lineOf(tpl, m.index), `${m[1].trim().slice(0, 80)}...`);
  }

  // --- Script patterns ---
  if (script) {
    const sc = script.content;
    for (const m of sc.matchAll(/watch\s*\([\s\S]{0,400}?deep\s*:\s*true/g)) add('deep-watch', 'medium', lineOf(script, m.index), 'deep watcher - traverses whole object on every change; watch a specific getter if possible');
    for (const { body, index } of computedBodies(sc)) {
      // Mutation only when sort/reverse/splice is called directly on a reactive path
      // (e.g. items.value.sort, props.rows.reverse) - not on the result of map/filter/slice/spread.
      const mut = body.match(/(?<![\w$)\].])([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\.(sort|reverse|splice)\s*\(/);
      if (mut && /\.value\b|^props\./.test(mut[1])) add('computed-mutates-source', 'high', lineOf(script, index), `${mut[1]}.${mut[2]}() inside computed mutates reactive source; copy first ([...x] or toSorted)`);
      if (/^\s*async\b|\bawait\b|\bfetch\s*\(|\baxios\b|\bapi\.\w+\s*\(/.test(body)) add('computed-side-effect', 'high', lineOf(script, index), 'async/API work inside computed');
      if (/\.value\s*=[^=]|\bemit\s*\(/.test(body)) add('computed-side-effect', 'high', lineOf(script, index), 'assigns state or emits inside computed');
    }
    for (const m of sc.matchAll(/\b(setInterval|addEventListener)\s*\(/g)) {
      const cleanup = m[1] === 'setInterval' ? /clearInterval/ : /removeEventListener/;
      if (!cleanup.test(sc)) add('missing-cleanup', 'high', lineOf(script, m.index), `${m[1]} without matching cleanup (onUnmounted)`);
    }
    for (const m of sc.matchAll(/\bref\s*\(\s*\[\s*\]\s*\)/g)) metrics.arrayRefs = (metrics.arrayRefs || 0) + 1;
    for (const m of sc.matchAll(/JSON\.parse\s*\(\s*JSON\.stringify/g)) add('json-deep-clone', 'low', lineOf(script, m.index), 'JSON deep clone - use structuredClone or avoid cloning');
  }

  // Names defined locally, for cross-file duplication detection.
  const definedFns = [...S.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>|function\s+(\w+)\s*\(/g)].map(m => m[1] || m[2]);
  const cssSelectors = style ? [...style.content.matchAll(/(^|\})\s*([.#][\w-]+)[^{]*\{/g)].map(m => m[2]) : [];

  return { file, metrics, findings, definedFns, cssSelectors, src, tpl, script };
}

// --- Cross-file duplication: normalized line shingles ---
function normalizeLine(l) {
  return l.trim().replace(/\s+/g, ' ').replace(/"[^"]*"/g, '"_"').replace(/\{\{[^}]*\}\}/g, '{{_}}').replace(/\b\d+(\.\d+)?\b/g, '0');
}
function duplication(results) {
  const map = new Map();
  for (const r of results) {
    const lines = r.src.split('\n');
    const norm = lines.map(normalizeLine);
    for (let i = 0; i + MIN_DUP <= norm.length; i++) {
      const win = norm.slice(i, i + MIN_DUP);
      if (win.filter(l => l.length > 3 && !/^[<\/>{}();,]*$/.test(l)).length < MIN_DUP - 1) continue;
      const h = crypto.createHash('md5').update(win.join('\n')).digest('hex');
      if (!map.has(h)) map.set(h, []);
      const arr = map.get(h);
      if (!arr.some(o => o.file === r.file && Math.abs(o.line - (i + 1)) < MIN_DUP)) arr.push({ file: r.file, line: i + 1, preview: lines[i].trim().slice(0, 70) });
    }
  }
  // Merge consecutive windows into blocks per (fileA, fileB) pair.
  const pairs = new Map();
  for (const occ of map.values()) {
    const files = [...new Set(occ.map(o => o.file))];
    if (files.length < 2) continue;
    const key = files.sort().join(' | ');
    if (!pairs.has(key)) pairs.set(key, { files, windows: 0, samples: [] });
    const p = pairs.get(key);
    p.windows++;
    if (p.samples.length < 3) p.samples.push(occ.map(o => `${path.basename(o.file)}:${o.line}`).join(', ') + `  ${occ[0].preview}`);
  }
  return [...pairs.values()].sort((a, b) => b.windows - a.windows).slice(0, 15)
    .map(p => ({ files: p.files, approxDuplicatedLines: p.windows + MIN_DUP - 1, samples: p.samples }));
}

function sharedNames(results, key, minFiles = 2) {
  const m = new Map();
  for (const r of results) for (const n of new Set(r[key])) {
    if (!m.has(n)) m.set(n, []);
    m.get(n).push(path.basename(r.file));
  }
  return [...m.entries()].filter(([, f]) => f.length >= minFiles).sort((a, b) => b[1].length - a[1].length)
    .slice(0, 25).map(([name, files]) => ({ name, files }));
}

// --- Main ---
const files = [...new Set(targets.flatMap(t => collect(path.resolve(t))))];
if (files.length === 0) { console.error('No .vue files found.'); process.exit(1); }
const cwd = process.cwd();
const results = files.map(analyzeFile);
const rel = f => path.relative(cwd, f).replace(/\\/g, '/');

const report = {
  scanned: files.length,
  components: results.map(r => ({ file: rel(r.file), metrics: r.metrics, findings: r.findings }))
    .sort((a, b) => b.metrics.lines - a.metrics.lines),
  crossFile: results.length > 1 ? {
    duplicatedBlocks: duplication(results).map(d => ({ ...d, files: d.files.map(rel) })),
    sameFunctionNames: sharedNames(results, 'definedFns'),
    sameCssSelectors: sharedNames(results, 'cssSelectors', 3),
  } : null,
};

if (asJson) { console.log(JSON.stringify(report, null, 2)); process.exit(0); }

// Compact markdown
const out = [];
out.push(`# Vue static analysis - ${report.scanned} component(s)\n`);
out.push('| File | Lines | API | ref/computed/watch | v-for | svg | findings (H/M/L) |');
out.push('|---|---|---|---|---|---|---|');
for (const c of report.components) {
  const m = c.metrics, f = c.findings;
  const sev = s => f.filter(x => x.severity === s).length;
  out.push(`| ${c.file} | ${m.lines} | ${m.apiStyle} | ${m.refs}/${m.computeds}/${m.watches} | ${m.vFor} | ${m.inlineSvgs} | ${sev('high')}/${sev('medium')}/${sev('low')} |`);
}
out.push('\n## Findings per component (candidates - verify in source)\n');
const order = { high: 0, medium: 1, low: 2 };
for (const c of report.components) {
  if (!c.findings.length) continue;
  out.push(`### ${c.file}`);
  for (const f of c.findings.sort((a, b) => order[a.severity] - order[b.severity])) out.push(`- [${f.severity}] ${f.rule} (line ${f.line}): ${f.detail}`);
  out.push('');
}
if (report.crossFile) {
  out.push('## Cross-file duplication\n');
  if (report.crossFile.duplicatedBlocks.length) {
    out.push(`Blocks of >= ${MIN_DUP} near-identical lines shared between files:`);
    for (const d of report.crossFile.duplicatedBlocks) {
      out.push(`- ${d.files.join(' + ')}: ~${d.approxDuplicatedLines} lines`);
      for (const s of d.samples) out.push(`    - ${s}`);
    }
  } else out.push('No duplicated blocks found.');
  if (report.crossFile.sameFunctionNames.length) {
    out.push('\nFunctions defined with the same name in multiple components (possible shared utility/composable):');
    for (const n of report.crossFile.sameFunctionNames) out.push(`- ${n.name}: ${n.files.join(', ')}`);
  }
  if (report.crossFile.sameCssSelectors.length) {
    out.push('\nCSS selectors redefined in 3+ components (possible shared styles/base component):');
    for (const n of report.crossFile.sameCssSelectors) out.push(`- ${n.name}: ${n.files.length} files`);
  }
}
console.log(out.join('\n'));
