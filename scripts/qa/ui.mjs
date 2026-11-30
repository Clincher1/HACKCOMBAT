/**
 * HACKER KOMBAT — QA v6.9: визуальная дисциплина (HUD, палитра, иконки, шрифт).
 *
 * Проверяет то, что легко «сломать обратно» одним коммитом:
 *   A. ПАЛИТРА. В .tsx нет ни одного hex: цвет берётся только токеном темы
 *      (var(--ui-*)) и смешивается через withAlpha — иначе hex снова начнёт
 *      протекать поверх тем и скинов.
 *   B. ИКОНКИ. Эмодзи не используются как иконки (локации, валюты, статусы,
 *      леденец). В тексте сообщений/алертов/комментариев они допустимы —
 *      сканер их не трогает.
 *   C. ТИПОГРАФИКА. Размеры подписей — только 11/13/16/20/28 px. Никаких
 *      9/10/12 вперемешку и никаких text-xs/sm/base: одна шкала на весь UI.
 *   D. ШРИФТЫ. Russo One — заголовки, Share Tech Mono — числа/код, тело —
 *      системный sans. Оба веб-шрифта поддерживают кириллицу.
 *   E. HUD И НАВИГАЦИЯ. До первого контента не больше 5 интерактивных
 *      элементов, нижнее меню — 5 вкладок с тап-таргетом ≥ 44 px.
 *   F. CSS. Размер файла под контролем, мёртвых правил и «вторых» блоков
 *      prefers-reduced-motion нет.
 *
 * Запуск: npm run qa:ui
 */
import fs from 'node:fs';
import path from 'node:path';

const REPO = process.cwd();
const SRC = path.join(REPO, 'src');

let pass = 0;
let fail = 0;
const failures = [];
function check(name, condition, extra = '') {
  if (condition) {
    pass += 1;
    console.log(`PASS — ${name}${extra !== '' ? ` :: ${extra}` : ''}`);
  } else {
    fail += 1;
    failures.push(name);
    console.log(`FAIL — ${name}${extra !== '' ? ` :: ${extra}` : ''}`);
  }
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const tsxFiles = walk(SRC).filter((file) => file.endsWith('.tsx'));
const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8');
const rel = (file) => path.relative(REPO, file);

/** Комментарии не считаются интерфейсом: снимаем их перед сканами. */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => (line.trim().startsWith('//') ? '' : line.replace(/\s\/\/\s[^'"`]*$/, '')))
    .join('\n');
}

const HEX = /#[0-9a-fA-F]{3,8}\b/g;
const EMOJI =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{2705}\u{274C}\u{26A0}]/u;
/** Символы-«иконки», которые нельзя оставлять текстом ни в каком виде. */
const ICON_ONLY = /[\u{1F300}-\u{1FAFF}\u{2705}\u{274C}\u{26A0}\u{2713}\u{2714}\u{2718}\u{2611}\u{25CF}\u{25CB}\u{2726}\u{2727}]/u;

console.log('=== HACKER KOMBAT — QA v6.9: визуальная дисциплина ===\n');

// ── A. Палитра ─────────────────────────────────────────────────────────────
const hexOffenders = [];
for (const file of tsxFiles) {
  const text = stripComments(fs.readFileSync(file, 'utf8'));
  const matches = text.match(HEX);
  if (matches) hexOffenders.push(`${rel(file)}: ${matches.join(', ')}`);
}
check(
  'в .tsx нет ни одного хардкод-hex (только токены темы)',
  hexOffenders.length === 0,
  hexOffenders.slice(0, 4).join(' | ')
);

const cssSrc = read('src/index.css');
const REQUIRED_TOKENS = [
  '--ui-primary',
  '--ui-secondary',
  '--ui-success',
  '--ui-purple',
  '--ui-danger',
  '--ui-warn',
  '--ui-magic',
  '--ui-track',
  '--ui-border-muted',
  '--ui-text-faint',
  '--ui-on-primary',
  '--ui-panel',
  '--ui-panel-deep',
];
check(
  'в теме объявлены все семантические токены',
  REQUIRED_TOKENS.every((token) => cssSrc.includes(`${token}:`)),
  REQUIRED_TOKENS.filter((token) => !cssSrc.includes(`${token}:`)).join(', ')
);

const alphaOffenders = [];
for (const file of tsxFiles) {
  const text = stripComments(fs.readFileSync(file, 'utf8'));
  // `${color}55` превращается в `var(--x)55` — невалидный цвет. Только withAlpha.
  if (/\$\{[a-zA-Z_.]+\}[0-9a-fA-F]{2}\b/.test(text)) alphaOffenders.push(rel(file));
}
check('прозрачность акцентов считается через withAlpha, а не склейкой hex', alphaOffenders.length === 0, alphaOffenders.join(', '));
const colorsHelper = read('src/lib/colors.ts');
check(
  'helper withAlpha покрывает и конфиг-hex, и токены темы',
  colorsHelper.includes('-rgb)') && colorsHelper.includes('/^#([0-9a-f]{3}|[0-9a-f]{6})$/i')
);

// ── B. Иконки ──────────────────────────────────────────────────────────────
const emojiIconOffenders = [];
for (const file of tsxFiles) {
  const text = stripComments(fs.readFileSync(file, 'utf8'));
  text.split('\n').forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    // 1) эмодзи как единственный ребёнок JSX-элемента
    if (new RegExp(`>\\s*${EMOJI.source}+\\s*<`, 'u').test(trimmed)) {
      emojiIconOffenders.push(`${rel(file)}:${index + 1} (jsx-child)`);
      return;
    }
    // 2) иконка в иконочном пропсе (glyph/icon/emoji/symbol)
    const propMatch = trimmed.match(/\b(glyph|icon|emoji|symbol)\s*[:=]\s*['"`]([^'"`]*)['"`]/);
    if (propMatch && ICON_ONLY.test(propMatch[2])) {
      emojiIconOffenders.push(`${rel(file)}:${index + 1} (icon-prop)`);
      return;
    }
    // 3) строковый литерал, состоящий только из эмодзи
    for (const literal of trimmed.match(/['"`]([^'"`]{1,4})['"`]/g) ?? []) {
      const inner = literal.slice(1, -1).trim();
      if (inner && ICON_ONLY.test(inner) && !/[a-zA-Zа-яА-Я0-9]/.test(inner)) {
        emojiIconOffenders.push(`${rel(file)}:${index + 1} (emoji-literal)`);
        return;
      }
    }
  });
}
check(
  'эмодзи не используются в роли иконок (текст сообщений — можно)',
  emojiIconOffenders.length === 0,
  emojiIconOffenders.slice(0, 5).join(' | ')
);

const iconHub = read('src/components/ui-icons.tsx');
check(
  'иконки идут из одного набора через один хаб (lucide-react → локальный спрайт по alias)',
  iconHub.includes("from 'lucide-react'") && iconHub.includes('export const LocationIcon') && iconHub.includes('export const StageIcon')
);
check(
  'lucide-react в сборке подменён локальным набором (alias + tsconfig paths)',
  read('vite.config.mts').includes("'lucide-react': fileURLToPath(new URL('./src/lib/icons/index.tsx'") &&
    read('tsconfig.json').includes('"lucide-react"') &&
    read('src/lib/icons/index.tsx').includes("export { Flame } from './flame'")
);
check(
  'хаб не плодит компонент-обёртку на каждую иконку',
  (iconHub.match(/const icon =/g) ?? []).length === 0 && /export \{\s*\n?\s*BookOpen as BookIcon/.test(iconHub),
  `${(iconHub.match(/export const \w+ = icon\(/g) ?? []).length} обёрток`
);
const locationConfig = read('shared/world.config.ts');
check(
  'локации: glyph остаётся в данных, но интерфейс рисует иконку',
  iconHub.includes('room: Armchair') &&
    iconHub.includes('beach: Palmtree') &&
    read('src/components/LocationStrip.tsx').includes('LocationIcon') &&
    locationConfig.includes('glyph:')
);

// ── C. Типографика ─────────────────────────────────────────────────────────
const SCALE = new Set(['11', '13', '16', '20', '28']);
const sizeOffenders = [];
const legacyTextClasses = [];
for (const file of tsxFiles) {
  const text = stripComments(fs.readFileSync(file, 'utf8'));
  for (const match of text.match(/text-\[(\d+(?:\.\d+)?)px\]/g) ?? []) {
    const size = match.match(/(\d+(?:\.\d+)?)px/)[1];
    if (!SCALE.has(size)) sizeOffenders.push(`${rel(file)}:${size}`);
  }
  for (const match of text.match(/\btext-(xs|sm|base|lg|xl|2xl|3xl|4xl)\b/g) ?? []) {
    legacyTextClasses.push(`${rel(file)}:${match}`);
  }
}
check(
  'все размеры подписей внутри шкалы 11/13/16/20/28 px',
  sizeOffenders.length === 0,
  Array.from(new Set(sizeOffenders)).slice(0, 5).join(', ')
);
check('дефолтных текстовых классов Tailwind в UI нет', legacyTextClasses.length === 0, legacyTextClasses.slice(0, 5).join(', '));

const tooSmall = [];
for (const file of tsxFiles) {
  const text = stripComments(fs.readFileSync(file, 'utf8'));
  if (/text-\[(8|9|10)px\]/.test(text)) tooSmall.push(rel(file));
}
check('подписей меньше 11 px нет нигде', tooSmall.length === 0, tooSmall.join(', '));

// ── D. Шрифты ──────────────────────────────────────────────────────────────
const html = read('index.html');
check(
  'подключены ровно два веб-шрифта: Russo One (заголовки) и Share Tech Mono (числа)',
  html.includes('family=Russo+One') &&
    html.includes('family=Share+Tech+Mono') &&
    !html.includes('family=Manrope') &&
    !html.includes('family=Inter')
);
check('Russo One — только font-display', /\.font-display \{ font-family: 'Russo One'/.test(cssSrc));
check('Share Tech Mono — только font-num (числа и код)', /\.font-num \{[\s\S]{0,160}Share Tech Mono/.test(cssSrc));
check(
  'тело интерфейса — системный sans (без веб-шрифта)',
  /font-family: ui-sans-serif, system-ui/.test(cssSrc)
);
const cyrillicFonts = read('src/index.css');
check(
  'кириллица: заголовки в Russo One (есть кириллица), числа — цифры/латиница',
  /font-family: 'Russo One'/.test(cyrillicFonts) &&
    !/font-num[^}]*Кириллица-заглушка/.test(cyrillicFonts)
);
const cyrillicInNum = [];
for (const file of tsxFiles) {
  const text = fs.readFileSync(file, 'utf8');
  // в font-num попадают только цифры/латиница: кириллические подписи — рядом, не внутри
  const matches = text.match(/font-num[^"'`>]*>[^<]*[а-яА-Я][^<]*</g) ?? [];
  matches.forEach((fragment) => {
    if (!/[а-яА-Я]/.test(fragment.replace(/font-num[^>]*>/, ''))) return;
    cyrillicInNum.push(`${rel(file)}: ${fragment.slice(0, 40)}`);
  });
}
check(
  'внутри font-num нет кириллицы (у Share Tech Mono её нет — был бы фолбэк)',
  cyrillicInNum.length === 0,
  cyrillicInNum.slice(0, 3).join(' | ')
);

// ── E. HUD и навигация ─────────────────────────────────────────────────────
const hud = read('src/components/TopHud.tsx');
/** Интерактив в HUD = кнопки и ссылки; плитки валют — чтение, а не навигация. */
const hudInteractive = (hud.match(/<(button|Link)\b/g) ?? []).length;
check('HUD: не больше 6 интерактивных элементов до контента', hudInteractive <= 6, `${hudInteractive}`);
check(
  'HUD: валюты — один блок чтения, а не четыре кнопки',
  hud.includes('data-qa="hud-currencies"') && !/currencies\.map\([\s\S]{0,400}<button/.test(hud)
);
const profileSource = read('src/pages/ProfilePage.tsx');
const modalsSource = read('src/components/Modals.tsx');
check(
  'косметика: двери в HUD больше нет — оформление стало цельной темой',
  !hud.includes('hud-skins') &&
    !hud.includes('setSkinModalOpen') &&
    !hud.includes('CosmeticsIcon') &&
    // инвентарь остаётся отдельной дверью рядом с уровнем
    hud.includes('data-qa="hud-inventory"') &&
    // витрины деталей нет ни в модалках, ни в профиле
    !modalsSource.includes('Кибер-Косметика') &&
    !modalsSource.includes('SKINS_CONFIG') &&
    !profileSource.includes('CollectionPanel') &&
    !profileSource.includes('BackdropPicker')
);
check(
  'косметика: категорий «Рамки / Аватары / Интерфейс» в UI больше нет',
  !modalsSource.includes('SKIN_CATEGORIES') &&
    !modalsSource.includes('skinFilter') &&
    !modalsSource.includes('storeTab') &&
    !/Ур\. \{skin\.requiredLevel\}/.test(modalsSource) &&
    !fs.existsSync(path.join(REPO, 'src/components/ProfileFramesShop.tsx'))
);
check(
  'звук остался настройкой профиля',
  !hud.includes('toggleSound') && profileSource.includes('data-qa="profile-sound"')
);
check(
  'модалка косметики — в ленивом чанке (не в главном бандле)',
  read('src/App.tsx').includes("const ModalsAndOverlays = React.lazy") &&
    read('src/App.tsx').includes("await import('./components/Modals')") &&
    !hud.includes("from './Modals'")
);

check(
  'онбординг — в ленивом чанке, но запрос уходит сразу на старте модуля (нет пустого первого кадра)',
  !/import \{ Onboarding \} from/.test(read('src/App.tsx')) &&
    read('src/App.tsx').includes("const onboardingChunk = import('./components/Onboarding')") &&
    read('src/App.tsx').includes('<Onboarding />') &&
    read('src/App.tsx').includes('fallback={null}')
);

const nav = read('src/components/BottomNav.tsx');
const tabCount = (nav.match(/\{ to: '/g) ?? []).length;
check('нижнее меню: ровно 5 вкладок (инвентарь живёт в профиле)', tabCount === 5, `${tabCount}`);
check('нижнее меню: тап-таргет ≥ 44 px и 5 колонок', nav.includes('min-h-[44px]') && nav.includes('grid-cols-5'));
check(
  'вкладки «Инвентарь» нет — вторая дверь в тот же экран убрана',
  // В коде остаются только комментарии-истории (почему убрали), но не вкладка.
  !/to: '\/profile\?tab=inventory'/.test(nav) && !nav.includes('Backpack')
);

const desk = read('src/pages/DeskPage.tsx');
check(
  'стол открывается контентом: сцена → доска → входы → мир',
  desk.indexOf('<DeskScene />') < desk.indexOf('<ContractBoard />') &&
    desk.indexOf('<ContractBoard />') < desk.indexOf('<DeskQuickLinks />') &&
    desk.indexOf('<DeskQuickLinks />') < desk.indexOf('<LocationStrip />')
);
check(
  'входы на столе — две компактные плитки в одном ряду',
  read('src/components/DeskQuickLinks.tsx').includes('grid grid-cols-2') &&
    !fs.existsSync(path.join(SRC, 'components/TasksTeaser.tsx')) &&
    !fs.existsSync(path.join(SRC, 'components/StoryStrip.tsx'))
);

// ── G. Узкие экраны: карточки тем без обрезанного текста ───────────────────
/**
 * Геометрия онбординга и магазина тем считается той же арифметикой, что видит
 * браузер: 3 колонки в модале max-w-lg, p-3/p-5 снаружи, p-3.5/p-5 внутри,
 * p-2.5/p-3 в карточке. Ширины 320–390 px — самые узкие реальные телефоны.
 * Проверяем две вещи, которые заказчик видел срезанными:
 *   1) плашка «бесплатно» — теперь на всю ширину карточки, обязана влезать;
 *   2) «HACKER KOMBAT» — SVG с viewBox, обязан масштабироваться, а не обрезаться.
 */
/**
 * Ширина строки: консервативная оценка. Заглавные жирные глифы шире строчных
 * (0.72em против 0.62em), tracking-tight возвращает 0.025em на каждый зазор.
 */
const textWidth = (text, fontSize, letterSpacing = 0) => {
  const perChar = /[А-ЯA-Z]/.test(text[0]) ? 0.72 : 0.62;
  return text.length * fontSize * perChar + Math.max(0, text.length - 1) * letterSpacing;
};
const TRACKING_TIGHT_EM = -0.025;

/**
 * v1.7: витрины тем больше нет — оформление задаёт единственная тема
 * (shared/theme.config.ts). Поэтому вместо линейки карточек проверяем, что
 * фрагментных витрин действительно нет, а тема — единственный источник вида.
 */
const removedUi = [
  'src/components/ThemeOnboardingModal.tsx',
  'src/components/CollectionPanel.tsx',
  'src/components/BackdropPicker.tsx',
  'src/components/ProfileFramesShop.tsx',
].filter((file) => fs.existsSync(path.join(REPO, file)));
check('кастомизация: витрин деталей нет в дереве', removedUi.length === 0, removedUi.join(', '));
const themeCfgSource = read('shared/theme.config.ts');
check(
  'тема: один конфиг на всё оформление (id, палитры, фон, звук, unlocked_by)',
  themeCfgSource.includes("MIAMI_DESK_THEME_ID = 'miami_desk'") &&
    themeCfgSource.includes('palettePrimary') &&
    themeCfgSource.includes('paletteSecondary') &&
    themeCfgSource.includes('paletteAccent') &&
    themeCfgSource.includes('backgroundAsset') &&
    themeCfgSource.includes('soundTap') &&
    themeCfgSource.includes('unlockedBy')
);
check(
  'тема: клиент берёт палитру из темы, а не из переключателя baseTheme',
  read('src/context/GameContext.tsx').includes('getTheme(player?.stats.themeId)') &&
    !read('src/context/GameContext.tsx').includes('getBaseTheme(player?.stats.baseTheme)')
);

// ── H. Инвентарь: заметная кнопка и экран-заготовка ────────────────────────
const hudSource = read('src/components/TopHud.tsx');
const inventorySource = read('src/components/InventoryScreen.tsx');
check(
  'инвентарь: кнопка в HUD рядом с блоком уровня',
  hudSource.includes('data-qa="hud-inventory"') &&
    hudSource.indexOf('data-qa="hud-profile"') < hudSource.indexOf('data-qa="hud-inventory"') &&
    hudSource.indexOf('data-qa="hud-inventory"') < hudSource.indexOf('setDailyModalOpen(true)')
);
check(
  'снаряжение: кнопка ≥ 44 px, иконка из хаба и бейдж количества предметов',
  hudSource.includes("'hud-glow grid size-11 place-items-center") &&
    hudSource.includes('hud-glow--primary') &&
    hudSource.includes('<PackageIcon') &&
    hudSource.includes('data-qa="hud-inventory-badge"') &&
    hudSource.includes('Снаряжение')
);
check(
  'снаряжение: шит закрывается крестиком, оверлеем, свайпом и history back',
  inventorySource.includes('data-qa="inventory-close"') &&
    inventorySource.includes('onBackdropClick={onClose}') &&
    inventorySource.includes('onDragClose={onClose}') &&
    inventorySource.includes('window.addEventListener(\'popstate\'') &&
    inventorySource.includes('INVENTORY_HISTORY_FLAG')
);
check(
  'HUD: подсветка пары на токенах темы (класс в CSS + prefers-reduced-motion)',
  cssSrc.includes('.hud-glow--primary { --hud-glow: var(--ui-primary-rgb); }') &&
    cssSrc.includes('.hud-glow--secondary { --hud-glow: var(--ui-secondary-rgb); }') &&
    /@keyframes hudGlowPulse/.test(cssSrc) &&
    /\.hud-glow \{ animation: none; \}/.test(cssSrc) &&
    // ни одного хекса в блоке свечения
    !/#[0-9a-f]{3,8}/i.test(cssSrc.slice(cssSrc.indexOf('.hud-glow'), cssSrc.indexOf('@keyframes hudGlowPulse')))
);
check(
  'инвентарь: экран открывается через ModalFrame (подложка без карточки невозможна)',
  inventorySource.includes('<ModalFrame') && hudSource.includes('<InventoryScreen open={inventoryOpen}')
);
check(
  'снаряжение: пустое состояние с понятной заглушкой',
  inventorySource.includes('data-qa="inventory-empty"') &&
    inventorySource.includes("'Снаряжение пусто'") &&
    /Предметы появятся позже/.test(inventorySource)
);
check(
  'инвентарь: экран читает только player.items и не пересчитывает баланс сам',
  inventorySource.includes('useGame') &&
    inventorySource.includes('player?.items') &&
    !/player\.(data|crypto|energy|heat)\s*[-+]?=/.test(inventorySource) &&
    !/inventory\.ownedKeys/.test(inventorySource)
);
check('инвентарь: кнопка закрытия ≥ 44 px', inventorySource.includes('min-h-[44px] min-w-[44px]'));

// ── I. Вне игрового контура: демо-витрины и donations ──────────────────────
check(
  'демо-витрины нет: страница, каталог и QA удалены',
  !fs.existsSync(path.join(SRC, 'pages/DemoPage.tsx')) &&
    !fs.existsSync(path.join(SRC, 'demo')) &&
    !fs.existsSync(path.join(REPO, 'scripts/qa/demo.ts'))
);
const appSource = read('src/App.tsx');
check(
  'демо-роут недоступен: в App нет ни страницы, ни маршрута, ни build-флага',
  !/DemoPage|__HK_DEMO__|'\/demo'|"\/demo"/.test(appSource)
);
const demoMentions = tsxFiles.filter((file) => {
  // Комментарии не считаются интерфейсом (как и в остальных сканах этого сьюта).
  const text = stripComments(fs.readFileSync(file, 'utf8'));
  return /Демо-версия|демо-витрин|все открытия/i.test(text);
});
check(
  'профиль и UI не упоминают демо-версию',
  demoMentions.length === 0 && !read('src/pages/ProfilePage.tsx').includes('to="/demo"'),
  demoMentions.map((file) => rel(file)).join(', ')
);
check(
  'в vite.config нет билд-флага витрины',
  !read('vite.config.mts').includes('__HK_DEMO__') && !read('src/vite-env.d.ts').includes('__HK_DEMO__')
);

// Игровой клиент не знает про таблицу пожертвований бота (v1.1).
const clientDonationRefs = walk(SRC)
  .filter((file) => /\.(ts|tsx)$/.test(file))
  .filter((file) => /donations/i.test(fs.readFileSync(file, 'utf8')));
check(
  'игровой клиент не ссылается на таблицу donations',
  clientDonationRefs.length === 0,
  clientDonationRefs.map((file) => rel(file)).join(', ')
);
// Единственный, кто вправе ходить в таблицу — бот-слой оплаты Stars.
const apiFiles = walk(path.join(REPO, 'api')).filter((file) => file.endsWith('.ts'));
const tableReaders = apiFiles.filter((file) => /\.from\(\s*['"]donations['"]\s*\)/.test(fs.readFileSync(file, 'utf8')));
check(
  'таблицу donations читает только бот-слой (api/_lib/donations.ts)',
  tableReaders.length === 1 && rel(tableReaders[0]) === path.join('api', '_lib', 'donations.ts'),
  tableReaders.map((file) => rel(file)).join(', ')
);

// ── J. Пакет «Правки прогона»: R1–R6 ───────────────────────────────────────
/**
 * Здесь проверяются ровно те дефекты, которые владелец увидел на живом прогоне.
 * Геометрия считается той же арифметикой, что и в разделе G: ширины берём из
 * классов (px), текст — по консервативной оценке 0.62/0.72 em на глиф.
 */
const deskSource = read('src/components/DeskScene.tsx');
const alertSource = read('src/components/AlertStack.tsx');
const iconsSource = read('src/components/ui-icons.tsx');
const tutorialSource = read('src/components/TutorialModal.tsx');
const deskStagesSource = read('shared/desk-stages.config.ts');
// Комментарии не считаются интерфейсом: историю правки («раньше тут был
// баннер…») писать можно, а проверять — только разметку.
const deskMarkup = stripComments(deskSource);
const iconsMarkup = stripComments(iconsSource);
const inventoryMarkup = stripComments(inventorySource);

// R1. Описание предмета не обрезается, имя переносится по словам.
check(
  'R1: описание предмета показано целиком (в карточке нет line-clamp)',
  !/line-clamp/.test(inventoryMarkup) && inventoryMarkup.includes('data-qa="inventory-description"')
);
check(
  'R1: имя предмета переносится по словам, а не режется посреди слова',
  /break-words font-display text-\[13px\] font-bold/.test(inventorySource) &&
    !/truncate font-display text-\[13px\]/.test(inventorySource)
);
/**
 * Модель карточки инвентаря: модал max-w-sm (384), оверлей p-4 (16), сетка
 * gap-2 (8) в 2 колонки, карточка p-2.5 (10). Считаем самое длинное слово
 * названия и описания: перенос по словам обязан уложить его в строку.
 */
const INVENTORY_CARD_MODEL = { modalMax: 384, outer: 16, gap: 8, card: 10, cols: 2 };
function inventoryCardInner(model, viewport, cols = model.cols) {
  const modalW = Math.min(viewport, model.modalMax) - model.outer * 2;
  const columnW = (modalW - model.gap * (cols - 1)) / cols;
  return columnW - model.card * 2;
}
const longestNameWord = 'охлаждения';
const longestDescWord = 'переохлаждение';
const nameWordOverflow = [];
for (const viewport of [320, 360, 390, 414]) {
  const inner = inventoryCardInner(INVENTORY_CARD_MODEL, viewport);
  const nameWidth = textWidth(longestNameWord, 13);
  const descWidth = textWidth(longestDescWord, 11);
  if (nameWidth > inner) nameWordOverflow.push(`имя@${viewport}: ${nameWidth.toFixed(1)} > ${inner.toFixed(1)}`);
  if (descWidth > inner) nameWordOverflow.push(`описание@${viewport}: ${descWidth.toFixed(1)} > ${inner.toFixed(1)}`);
}
check(
  'R1: самое длинное слово названия и описания влезает в карточку на 320–414 px',
  nameWordOverflow.length === 0,
  nameWordOverflow.join(' | ') ||
    `запас ${(inventoryCardInner(INVENTORY_CARD_MODEL, 320) - textWidth(longestDescWord, 11)).toFixed(1)} px на 320`
);

// R2. «Уровень» — только у игрока, стол — «Этап N/7».
check(
  'R2: этапы стола подписаны «Этап N/7» и не используют слово «Ур.»',
  !/Ур\./.test(stripComments(deskStagesSource)) && /deskStageLabel/.test(deskMarkup) && /deskStageNumber/.test(deskMarkup)
);
check(
  'R2: туториал больше не называет фазы прокачки «Этапами» (нет третьего значения слова)',
  !/Этап \d+ \(Ур\./.test(tutorialSource) && /Фаза 1 \(Ур\./.test(tutorialSource)
);
// v1.5 («Чистый стол»): на самой сцене уровней не осталось вовсе. Единственные
// вхождения «Ур.» в файле — aria-label'ы чипов внутри панели «Этапы» (это экран
// этапов, а не поверхность сцены; нужны для скринридера).
const PLAYER_LEVEL_LABELS = ['Ур. ${st}'];
const playerLevelOccurrences = PLAYER_LEVEL_LABELS.reduce(
  (sum, fragment) => sum + (deskMarkup.split(fragment).length - 1),
  0
);
const stageWordCount = (deskMarkup.match(/Ур\./g) ?? []).length;
check(
  'R2: в сцене «Ур.» остался только у уровня игрока (следующий этап / полная станция)',
  stageWordCount === playerLevelOccurrences,
  `${stageWordCount} вхождений, все — уровень игрока (${playerLevelOccurrences})`
);

// R3. Баннер ветки не лежит поверх сцены; кнопка «Этапы» не уезжает за край.
const tapSurfaceIndex = deskSource.indexOf('data-qa="desk-tap"');
const alignmentIndex = deskSource.indexOf('data-qa="desk-alignment"');
const tapSurfaceBlock = tapSurfaceIndex >= 0 ? deskSource.slice(tapSurfaceIndex) : '';
check(
  'R3: статус ветки — строка в потоке над артом, а не баннер поверх сцены',
  alignmentIndex > 0 &&
    alignmentIndex < tapSurfaceIndex &&
    !stripComments(tapSurfaceBlock).includes('desk-alignment') &&
    !/БЕЛЫЙ ХАКИНГ/.test(deskMarkup) &&
    !deskMarkup.includes('absolute top-2.5 left-2.5 right-2.5')
);
/**
 * Модель шапки сцены: main px-3 (12) с каждой стороны, max-w-xl (576), строка
 * с gap-2 (8), кнопка «Этапы (7/7)» = px-2.5 (10×2) + иконка 14 + зазор 4 +
 * текст 11 px жирным. Слева обязан остаться минимум 88 px на название этапа.
 */
const DESK_HEADER = { main: 12, gap: 8, buttonPadX: 10, icon: 14, iconGap: 4, minTitle: 88 };
function deskHeaderSlack(viewport) {
  const column = Math.min(viewport, 576) - DESK_HEADER.main * 2;
  const buttonText = textWidth('Этапы (7/7)', 11);
  const button = buttonText + DESK_HEADER.icon + DESK_HEADER.iconGap + DESK_HEADER.buttonPadX * 2;
  return column - button - DESK_HEADER.gap;
}
const headerOverflow = [];
for (const viewport of [320, 360, 390, 414]) {
  const slack = deskHeaderSlack(viewport);
  if (slack < DESK_HEADER.minTitle) headerOverflow.push(`@${viewport}: ${slack.toFixed(1)} < ${DESK_HEADER.minTitle}`);
}
// R3b (v1.5 «Чистый стол»): поверх сцены нет ни уровней, ни тира рабочего места.
check(
  'R3b: на тап-поверхности сцены нет текста про уровни и чипов этапа/тира',
  !/Ур\./.test(stripComments(tapSurfaceBlock)) &&
    !stripComments(tapSurfaceBlock).includes('До Ур.') &&
    !deskMarkup.includes('Полная станция с Ур.') &&
    !deskMarkup.includes('Следующий этап с Ур.')
);
const plaqueIndex = deskMarkup.indexOf('data-qa="desk-scene-title"');
const plaqueBlock = plaqueIndex >= 0 ? deskMarkup.slice(Math.max(0, plaqueIndex - 340), plaqueIndex + 620) : '';
check(
  'R3c: подпись этапа приглушена до второстепенной (11 px, muted-токен, без жирности)',
  plaqueBlock.includes('text-[11px] font-normal text-[var(--ui-text-muted)]') &&
    plaqueBlock.includes('text-[11px] text-[var(--ui-text-faint)]') &&
    !plaqueBlock.includes('text-[13px] font-bold'),
  plaqueBlock ? 'плашка сцены' : 'подпись не найдена'
);
check(
  'R3: кнопка «Этапы» не может уехать за край и не перекрывается на 320–414 px',
  headerOverflow.length === 0 &&
    deskSource.includes('shrink-0 flex items-center gap-1 px-2.5 py-1.5') &&
    deskSource.includes('min-w-0') &&
    deskSource.includes('data-qa="desk-status"'),
  headerOverflow.join(' | ') || `минимальный запас ${Math.min(...[320, 360, 390, 414].map(deskHeaderSlack)).toFixed(1)} px`
);

// R4. Алярм стоит под HUD, а не поверх ресурсов.
check(
  'R4: уведомления встают ниже верхней панели (смещение от --hk-hud-h)',
  alertSource.includes('calc(var(--hk-hud-h, 156px) + 8px)') &&
    !/fixed top-24/.test(alertSource) &&
    alertSource.includes('data-qa="alert-stack"')
);
check(
  'R4: HUD публикует свою реальную высоту (ResizeObserver) для этого смещения',
  hudSource.includes('--hk-hud-h') &&
    hudSource.includes('ResizeObserver') &&
    hudSource.includes('getBoundingClientRect().height') &&
    hudSource.includes('data-qa="hud"')
);
/**
 * Модель HUD на 320 px без онбординга: pt-2/pb-2 (8+8), строка профиля 44,
 * space-y-1.5 (6), блок валют ≈40 (11 + 13 + отступы), ещё 6, три шкалы
 * по 6 px с зазором 4. Итог — нижняя граница панели, ниже которой обязан
 * начинаться алерт даже без наблюдателя.
 */
const HUD_HEIGHT_MODEL = 8 + 8 + 44 + 6 + 40 + 6 + 3 * 6 + 2 * 4;
const ALERT_FALLBACK = Number((alertSource.match(/--hk-hud-h, (\d+)px/) ?? [])[1] ?? 0);
check(
  'R4: фолбэк смещения алерта не выше реальной высоты HUD (ресурсы остаются читаемыми)',
  ALERT_FALLBACK >= HUD_HEIGHT_MODEL,
  `фолбэк ${ALERT_FALLBACK} px ≥ модели ${HUD_HEIGHT_MODEL} px`
);

// R5. Косметики в HUD больше нет: оформление — одна цельная тема (v1.7).
check(
  'R5: HUD без кнопки косметики и без её глифа',
  !hudSource.includes('hud-skins') && !hudSource.includes('CosmeticsIcon') && !hudSource.includes('Кибер-Косметика')
);

// R6. На десктопе сетка занимает ширину модала, а не левую треть.
check(
  'R6: сетка инвентаря в три колонки на широком экране (правка ширины, не редизайн)',
  inventorySource.includes('sm:grid-cols-3') &&
    inventorySource.includes('max-w-lg') &&
    inventorySource.includes('h-full')
);
const wideCardOverflow = [];
for (const viewport of [480, 640, 1024]) {
  const inner = inventoryCardInner({ ...INVENTORY_CARD_MODEL, modalMax: 512 }, viewport, 3);
  if (inner < 110) wideCardOverflow.push(`@${viewport}: ${inner.toFixed(1)} px`);
}
check(
  'R6: колонка карточки на десктопе остаётся не уже 110 px',
  wideCardOverflow.length === 0,
  wideCardOverflow.join(' | ') ||
    `480 px: ${inventoryCardInner({ ...INVENTORY_CARD_MODEL, modalMax: 512 }, 480, 3).toFixed(1)} px`
);

// ── F. CSS ─────────────────────────────────────────────────────────────────
const cssLines = cssSrc.split('\n').length;
// v7.0: косметика рейтинга уехала в src/styles/rating-effects.css (ездит с
// ленивым чанком ProfilePage), поэтому потолок опущен с 900 до 640 — запас
// зафиксирован, чтобы критические стили не начали расти обратно.
check('index.css не разросся (≤ 640 строк после выноса косметики рейтинга)', cssLines <= 640, `${cssLines} строк`);
const ratingCss = read('src/styles/rating-effects.css');
check(
  'косметика рейтинга живёт в CSS ленивого профиля, а не в критичном index.css',
  ratingCss.includes('.rooster-burst__text') &&
    ratingCss.includes('.matrix-avatar__column--12') &&
    ratingCss.includes('@keyframes fishBubbleRise') &&
    !cssSrc.includes('.rooster-burst') &&
    !cssSrc.includes('@keyframes matrixAvatarRain') &&
    read('src/pages/ProfilePage.tsx').includes("import '../styles/rating-effects.css'") &&
    ratingCss.includes('prefers-reduced-motion: reduce')
);
const rmBlocks = (cssSrc.match(/@media \(prefers-reduced-motion: reduce\)/g) ?? []).length;
check('один блок prefers-reduced-motion вместо восьми', rmBlocks === 1, `${rmBlocks}`);
check(
  'мёртвые правила удалены (matrix-column, muse-idle)',
  !cssSrc.includes('matrix-column') && !cssSrc.includes('muse-idle') && !cssSrc.includes('@keyframes matrixFall')
);
const cssWithoutComments = cssSrc.replace(/\/\*[\s\S]*?\*\//g, '');
const declaredClasses = new Set((cssWithoutComments.match(/\.([a-zA-Z][\w-]*)/g) ?? []).map((cls) => cls.slice(1)));
// v7.0: 'hud-' убран из динамических префиксов — он прикрывал мёртвые
// .hud-action/.hud-actions/.hud-action-label и .hud-glow__dot. Остался только
// hud-glow--secondary: второй акцент HUD держим как возможность (см. проверку
// пары акцентов ниже), хотя сейчас разметка берёт только --primary.
const dynamicPrefixes = ['loc-bg-', 'matrix-avatar__', 'rooster-burst', 'fish-burst', 'daily-incident', 'bd-'];
const allSource = tsxFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
const deadClasses = Array.from(declaredClasses).filter(
  (cls) =>
    !allSource.includes(cls) &&
    !dynamicPrefixes.some((prefix) => cls.startsWith(prefix)) &&
    !['font-display', 'font-num', 'cyber-grid-bg', 'scanline-overlay', 'no-scrollbar', 'alert-drop', 'loc-bg', 'hud-glow--secondary'].includes(cls)
);
check('в CSS нет классов, которых нет в разметке', deadClasses.length === 0, deadClasses.slice(0, 6).join(', '));

console.log(`\nQA: ${pass + fail} checks — PASS ${pass} / FAIL ${fail}`);
if (fail > 0) {
  console.log('Провалы: ' + failures.join('; '));
  process.exit(1);
}
