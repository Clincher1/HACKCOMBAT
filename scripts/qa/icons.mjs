#!/usr/bin/env node
/**
 * QA: иконки — локальный набор против lucide.
 *
 * Зачем: `lucide-react` заменён на собственные контуры (`src/lib/icons/`), чтобы
 * выкинуть из бандла фабрику createLucideIcon на каждую иконку. Имена и
 * геометрия должны остаться ровно теми же — иначе интерфейс поедет на пиксель,
 * а это уже не «только вес».
 *
 * Проверка: рендерим наши иконки и одноимённые иконки lucide в статическую
 * разметку и сравниваем последовательность фигур (tag + геометрические атрибуты).
 * Классы, aria-*, key и порядок атрибутов намеренно игнорируются — они не
 * влияют на картинку.
 *
 * Лог числовой: сколько иконок, сколько фигур, сколько расхождений.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ICONS_DIR = path.join(ROOT, 'src/lib/icons');
const TMP = path.join(ICONS_DIR, '.qa-icons.build.mjs');

const rel = (p) => path.relative(ROOT, p);
let failures = 0;

function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
}

// ── 1. Файлы и имена ───────────────────────────────────────────────────────
const files = fs
  .readdirSync(ICONS_DIR)
  .filter((f) => f.endsWith('.tsx') && f !== 'index.tsx' && f !== 'base.tsx')
  .sort();
const exports = new Map(); // имя → файл
for (const file of files) {
  const src = fs.readFileSync(path.join(ICONS_DIR, file), 'utf8');
  const names = [...src.matchAll(/export const (\w+) = icon\(/g)].map((m) => m[1]);
  if (names.length !== 1) {
    check(`${file}: ровно один экспорт`, false, `${names.length}`);
  }
  for (const n of names) exports.set(n, file);
}

const barrel = fs.readFileSync(path.join(ICONS_DIR, 'index.tsx'), 'utf8');
const barrelNames = [...barrel.matchAll(/export \{ (\w+) \} from '\.\/([\w-]+)'/g)].map((m) => m[1]);

check(
  'каждая иконка — отдельный модуль (иначе чанк утащит весь набор в entry)',
  exports.size === files.length && exports.size > 0,
  `${files.length} файлов / ${exports.size} имён`
);
check(
  'barrel экспортирует все модули и только их',
  barrelNames.length === exports.size && barrelNames.every((n) => exports.has(n)),
  `${barrelNames.length} / ${exports.size}`
);

// Импорты из 'lucide-react' в приложении должны разрешаться в наш barrel.
const aliasHits = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      walk(full);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) {
      if (!/\.mts$/.test(entry.name)) continue;
    }
    const src = fs.readFileSync(full, 'utf8');
    for (const m of src.matchAll(/import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+'lucide-react'/g)) {
      for (const raw of m[1].split(',')) {
        const name = raw.trim().split(/\s+as\s+/)[0].trim();
        if (!name) continue;
        if (!exports.has(name)) aliasHits.push(`${rel(full)}: ${name}`);
      }
    }
  }
};
walk(path.join(ROOT, 'src'));

check(
  'все импортируемые из lucide-react имена есть в локальном наборе',
  aliasHits.length === 0,
  aliasHits.slice(0, 5).join(' | ')
);

// Динамические имена: набор рендерится только через статические импорты и
// локальные словари (`GOAL_ICONS[key]`), а не через `import * as Icons` —
// иначе Vite не смог бы tree-shake'ить и в чанк уехали бы все 95 контуров.
const dynamicHits = [];
const scanDynamic = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDynamic(full);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    const src = fs.readFileSync(full, 'utf8');
    if (/import\s+\*\s+as\s+\w+\s+from\s+'lucide-react'/.test(src) || /require\(\s*'lucide-react'\s*\)/.test(src)) {
      dynamicHits.push(rel(full));
    }
  }
};
scanDynamic(path.join(ROOT, 'src'));
check('нет динамического импорта всего набора (`import * as … from lucide-react`)', dynamicHits.length === 0, dynamicHits.join(' | '));

// ── 2. Сборка barrel'а для рендера ─────────────────────────────────────────
execFileSync(
  path.join(ROOT, 'node_modules/.bin/esbuild'),
  [
    path.join(ICONS_DIR, 'index.tsx'),
    '--bundle',
    '--format=esm',
    '--platform=node',
    '--jsx=automatic',
    '--external:react',
    '--external:react/jsx-runtime',
    `--outfile=${TMP}`,
    '--log-level=warning',
  ],
  { cwd: ROOT, stdio: 'inherit' }
);

const React = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');
const ours = await import(pathToFileURL(TMP).href);
const lucide = await import('lucide-react');
fs.rmSync(TMP, { force: true });

// ── 3. Сравнение геометрии ─────────────────────────────────────────────────
const GEOM = new Set([
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'width',
  'height',
  'points',
  'transform',
  'fill',
  'stroke',
  'stroke-width',
]);

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 1000) / 1000) : v.trim();
};

function signature(markup) {
  const shapes = [];
  for (const m of markup.matchAll(/<([a-zA-Z]+)\s([^>]*?)\/?>/g)) {
    const tag = m[1];
    if (tag === 'svg') continue;
    const attrs = [];
    for (const a of m[2].matchAll(/([\w:-]+)="([^"]*)"/g)) {
      if (!GEOM.has(a[1])) continue;
      attrs.push(`${a[1]}=${num(a[2])}`);
    }
    attrs.sort();
    shapes.push(`${tag}(${attrs.join(',')})`);
  }
  return shapes;
}

const svgAttrs = (markup) => {
  const m = markup.match(/^<svg\s([^>]*)>/);
  const out = {};
  if (!m) return out;
  for (const a of m[1].matchAll(/([\w:-]+)="([^"]*)"/g)) out[a[1]] = a[2];
  return out;
};

const names = [...exports.keys()].sort();
let shapesTotal = 0;
const missing = [];
const empty = [];
const shapeMismatch = [];
const attrMismatch = [];

for (const name of names) {
  const Our = ours[name];
  const Ref = lucide[name];
  if (!Our) {
    missing.push(`${name}: нет экспорта из barrel`);
    continue;
  }
  if (typeof Ref !== 'function' && typeof Ref !== 'object') {
    missing.push(`${name}: нет в lucide`);
    continue;
  }

  const ourMarkup = renderToStaticMarkup(React.createElement(Our));
  const refMarkup = renderToStaticMarkup(React.createElement(Ref));
  const ourShapes = signature(ourMarkup);
  const refShapes = signature(refMarkup);
  shapesTotal += ourShapes.length;

  if (ourShapes.length === 0) empty.push(name);
  if (ourShapes.join('|') !== refShapes.join('|')) shapeMismatch.push(name);

  const a = svgAttrs(ourMarkup);
  const b = svgAttrs(refMarkup);
  const bad = [];
  if (a.viewBox !== b.viewBox) bad.push(`viewBox ${a.viewBox}≠${b.viewBox}`);
  if (a.width !== b.width || a.height !== b.height) bad.push(`size ${a.width}×${a.height}≠${b.width}×${b.height}`);
  if ((a.stroke ?? 'currentColor') !== (b.stroke ?? 'currentColor')) bad.push(`stroke ${a.stroke}≠${b.stroke}`);
  if (a.fill !== b.fill) bad.push(`fill ${a.fill}≠${b.fill}`);
  if (a['stroke-width'] !== b['stroke-width']) bad.push(`strokeWidth ${a['stroke-width']}≠${b['stroke-width']}`);
  if (a['aria-hidden'] !== 'true') bad.push('нет aria-hidden');
  if (bad.length) attrMismatch.push(`${name}: ${bad.join(', ')}`);
}

check('каждая иконка найдена и у нас, и в lucide', missing.length === 0, missing.slice(0, 5).join(' | '));
check('ни одна иконка не отрендерилась пустой', empty.length === 0, empty.slice(0, 5).join(' | '));
check(
  'геометрия совпадает с lucide (тег + d/cx/cy/r/… по порядку)',
  shapeMismatch.length === 0,
  shapeMismatch.slice(0, 5).join(' | ')
);
check('корневой svg: viewBox/размер/обводка/aria', attrMismatch.length === 0, attrMismatch.slice(0, 5).join(' | '));

const stat = fs.statSync(path.join(ICONS_DIR, 'base.tsx'));
console.log(
  `иконок: ${names.length}, фигур: ${shapesTotal}, расхождений: ${
    missing.length + empty.length + shapeMismatch.length + attrMismatch.length
  }`
);

if (failures > 0) {
  console.log(`\nicons: ${failures} проверок провалено`);
  process.exit(1);
}
console.log('icons: все проверки пройдены');
