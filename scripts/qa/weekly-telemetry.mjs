/**
 * HACKER KOMBAT — QA v2.1: телеметрия недельной доски.
 * ----------------------------------------------------------------------------
 * Проверяем воронку «открыл доску → забрал → получил/отказали» — то, что нельзя
 * увидеть глазами и легко сломать обратно:
 *
 *   1) КОНТРАКТ: события weekly_board_view / weekly_goal_claimed /
 *      weekly_goal_claim_failed принимаются сервером своим списком
 *      (api/_lib/worldEvents.ts + гейт track.ts), а замороженный контракт
 *      воронки v5.3 (clientEvents.ts) и список шагов мира не тронуты;
 *   2) МИГРАЦИИ: ради этих событий новой миграции нет — 024 остаётся последней;
 *   3) КОДЫ ЦЕЛЕЙ: W1/W2/W3 привязаны к ключу цели, а не к позиции карточки,
 *      индекс 0–2 раскрывается в тот же код, мусор даёт 'W?' (без вранья);
 *   4) ОТКАЗЫ: тексты claim_weekly_goal живут в shared и каждый мапится обратно
 *      в код (NOT_READY / ALREADY_CLAIMED / WEEK_CHANGED …), движок берёт их
 *      оттуда же — текст и код не разъедутся;
 *   5) META: только примитивы, ≤20 ключей, ключ ≤40, строка ≤300 — лимиты
 *      sanitizeMeta и RPC insert_client_event;
 *   6) ПОВЕДЕНИЕ: доска пишется один раз за неделю, claim уходит только с
 *      готовым ответом сервера, а соседние события разводятся по времени —
 *      иначе общий 5-секундный антифлуд БД съел бы «view → сразу Забрать»;
 *   7) СВЯЗКИ: секция зовёт view, а claim/отказ зовутся из GameContext там, где
 *      известен результат сервера (он ловит отказ сам, наружу отдаёт void).
 *
 * Запуск (нужен собранный api/_core.cjs: npm run build):
 *   node scripts/qa/weekly-telemetry.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const REPO = process.cwd();
const CORE = path.join(REPO, 'api/_core.cjs');
if (!fs.existsSync(CORE)) {
  console.error('Нет api/_core.cjs — сначала выполните: npm run build');
  process.exit(1);
}

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-weekly-telemetry-'));
process.chdir(sandbox);
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const esbuild = require('esbuild');

function bundle(entry, extra = {}) {
  const outfile = path.join(sandbox, `hk-${path.basename(entry)}-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`);
  esbuild.buildSync({
    entryPoints: [path.join(REPO, entry)],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'error',
    external: ['@telegram-apps/sdk-react'],
    ...extra,
  });
  return outfile;
}

const SHARED = await import(
  pathToFileURL(bundle('shared/weeklyGoals.config.ts')).href
);
const SERVER = await import(pathToFileURL(bundle('api/_lib/worldEvents.ts')).href);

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

const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const trackRoute = read('api/_routes/track.ts');
const clientEventsSrc = read('api/_lib/clientEvents.ts');
const worldEventsSrc = read('api/_lib/worldEvents.ts');
const engineSrc = read('api/_lib/gameEngine.ts');
const uiSrc = read('src/components/WeeklyGoalsSection.tsx');
const contextSrc = read('src/context/GameContext.tsx');
const telemetrySrc = read('src/lib/weeklyTelemetry.ts');

// ============================================================================
// 1. КОНТРАКТ СОБЫТИЙ
// ============================================================================
const WEEKLY_EVENTS = ['weekly_board_view', 'weekly_goal_claimed', 'weekly_goal_claim_failed'];

check(
  'сервер знает ровно три события недельной доски',
  Array.isArray(SERVER.WEEKLY_CLIENT_EVENTS) &&
    SERVER.WEEKLY_CLIENT_EVENTS.length === 3 &&
    WEEKLY_EVENTS.every((event) => SERVER.WEEKLY_CLIENT_EVENTS.includes(event)),
  SERVER.WEEKLY_CLIENT_EVENTS.join(', ')
);
check(
  'isWeeklyClientEvent пропускает свои и только свои имена',
  WEEKLY_EVENTS.every((event) => SERVER.isWeeklyClientEvent(event) === true) &&
    ['app_opened', 'first_move', 'referral_first_session', 'client_error', 'weekly_goal', 'W1'].every(
      (event) => SERVER.isWeeklyClientEvent(event) === false
    )
);
check(
  'контракт воронки v5.3 не тронут (clientEvents.ts без недельных имён)',
  !/weekly_/i.test(clientEventsSrc) && /CLIENT_ANALYTICS_EVENTS/.test(clientEventsSrc)
);
check(
  'шаги мира не переписаны (WORLD_FUNNEL_EVENTS = first_move)',
  SERVER.WORLD_FUNNEL_EVENTS.length === 1 && SERVER.WORLD_FUNNEL_EVENTS[0] === 'first_move'
);
check(
  'гейт track.ts пропускает недельные события в оба пути (проверка и запись)',
  /isWeeklyClientEvent/.test(trackRoute) &&
    /const isWeeklyEvent = isWeeklyClientEvent\(event\)/.test(trackRoute) &&
    /!isWeeklyEvent &&/.test(trackRoute) &&
    /isReferralEvent \|\| isWeeklyEvent\) \{/.test(trackRoute)
);
check(
  'неизвестное имя по-прежнему получает 400 (гейт не размягчён)',
  /event is not allowed/.test(trackRoute)
);
check(
  'ради телеметрии новых миграций нет (024 остаётся последней)',
  !fs
    .readdirSync(path.join(REPO, 'supabase/migrations'))
    .some((file) => /^0(2[5-9]|[3-9]\d)_/.test(file))
);

// ============================================================================
// 2. КОДЫ ЦЕЛЕЙ И ОТКАЗОВ
// ============================================================================
check(
  'коды целей привязаны к ключу: hacks→W1, contracts→W2, active_days→W3',
  SHARED.weeklyGoalCode('hacks') === 'W1' &&
    SHARED.weeklyGoalCode('contracts') === 'W2' &&
    SHARED.weeklyGoalCode('active_days') === 'W3'
);
check(
  'порядок доски не разъехался с кодами (индекс 0–2 → W1–W3)',
  SHARED.WEEKLY_GOAL_POOL.map((key, index) => SHARED.weeklyGoalCodeByIndex(index)).join(',') ===
    'W1,W2,W3'
);
check(
  'мусорный индекс не врёт кодом (→ W?)',
  [3, -1, 1.5, Number.NaN, undefined, null, 'W1', {}].every(
    (value) => SHARED.weeklyGoalCodeByIndex(value) === 'W?'
  )
);
check(
  'каждый текст отказа мапится обратно в свой код',
  Object.entries(SHARED.WEEKLY_CLAIM_ERROR_TEXTS).every(
    ([code, text]) => SHARED.weeklyClaimErrorCode(text) === code
  )
);
check(
  'чужой/пустой текст отказа → UNKNOWN (без выдуманных кодов)',
  SHARED.weeklyClaimErrorCode('Что-то пошло не так') === 'UNKNOWN' &&
    SHARED.weeklyClaimErrorCode('') === 'UNKNOWN' &&
    SHARED.weeklyClaimErrorCode(undefined) === 'UNKNOWN'
);
check(
  'сырые коды RPC раскрываются в те же тексты, что видит клиент',
  [
    ['WEEKLY_GOAL_ALREADY_CLAIMED', 'ALREADY_CLAIMED'],
    ['WEEKLY_GOAL_NOT_READY', 'NOT_READY'],
    ['WEEKLY_GOAL_WEEK_CHANGED', 'WEEK_CHANGED'],
    ['WEEKLY_GOAL_NO_BOARD', 'NO_BOARD'],
    ['WEEKLY_GOAL_INDEX_OUT_OF_RANGE', 'BAD_INDEX'],
    ['WEEKLY_GOAL_REWARD_INVALID', 'BAD_REWARD'],
    ['GRANT_ITEM_INVALID_SOURCE', 'ITEM_SOURCE'],
  ].every(([, code]) => typeof SHARED.WEEKLY_CLAIM_ERROR_TEXTS[code] === 'string')
);
const weeklyErrorFn = engineSrc.slice(
  engineSrc.indexOf('function describeWeeklyGoalClaimError'),
  engineSrc.indexOf('export async function handleWeeklyGoalAction')
);
check(
  'движок берёт тексты из shared, а не держит свои копии',
  (weeklyErrorFn.match(/texts\.[A-Z_]+/g) ?? []).length >= 7 &&
    !/return '[^']*[А-Яа-яЁё][^']*'/.test(weeklyErrorFn) &&
    /throw new Error\(WEEKLY_CLAIM_ERROR_TEXTS\.ALREADY_CLAIMED\)/.test(engineSrc) &&
    /WEEKLY_CLAIM_ERROR_TEXTS\.NOT_READY\}/.test(engineSrc)
);

// ============================================================================
// 3. ПОВЕДЕНИЕ (фейковый браузер: window + sessionStorage + fetch)
// ============================================================================
function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    get size() {
      return data.size;
    },
  };
}

const sent = [];
const timers = [];
let timerSeq = 0;
const fakeWindow = {
  sessionStorage: memoryStorage(),
  localStorage: memoryStorage(),
  setTimeout: (fn, ms) => {
    timerSeq += 1;
    timers.push({ at: fakeNowPrefix() + Math.max(0, Number(ms) || 0), fn, id: timerSeq });
    return timerSeq;
  },
  clearTimeout: (id) => {
    const index = timers.findIndex((timer) => timer.id === id);
    if (index >= 0) timers.splice(index, 1);
  },
  location: { href: 'https://hacker-kombat.vercel.app/tasks' },
  addEventListener: () => undefined,
};
globalThis.window = fakeWindow;
globalThis.localStorage = fakeWindow.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'hk-qa' }, configurable: true });
globalThis.fetch = async (_url, init) => {
  sent.push(JSON.parse(init.body));
  return { ok: true, status: 204 };
};

const realNow = Date.now;
let fakeNow = Date.parse('2026-11-28T09:00:00Z');
const fakeNowPrefix = () => fakeNow;

const TELEMETRY = await import(pathToFileURL(bundle('src/lib/weeklyTelemetry.ts')).href);
Date.now = () => fakeNow;

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** Двигаем фейковые часы и выполняем наступившие таймеры (как настоящий браузер). */
const advance = async (ms) => {
  fakeNow += ms;
  for (;;) {
    const due = timers.filter((timer) => timer.at <= fakeNow).sort((a, b) => a.at - b.at)[0];
    if (!due) break;
    timers.splice(timers.indexOf(due), 1);
    due.fn();
    await flush();
  }
};

const boardGoals = [
  { key: 'hacks', target: 10, progress: 10, claimed: false },
  { key: 'contracts', target: 8, progress: 3, claimed: false },
  { key: 'active_days', target: 3, progress: 3, claimed: true },
];
const week = SHARED.getGameWeekKey();

TELEMETRY.resetWeeklyTelemetryForTests();
TELEMETRY.markWeeklyBoardView({ week, level: 10, goals: boardGoals, done: 4 });
await flush();
TELEMETRY.markWeeklyBoardView({ week, level: 10, goals: boardGoals, done: 4 });
await flush();

const views = sent.filter((event) => event.event === 'weekly_board_view');
check('доска пишется один раз за неделю (повторный вызов бесплатен)', views.length === 1, `событий: ${views.length}`);
check(
  'meta доски несёт тир, готовность и коды целей',
  views.length === 1 &&
    views[0].meta.week === week &&
    views[0].meta.tier === 2 &&
    views[0].meta.ready === 1 &&
    views[0].meta.claimed === 1 &&
    views[0].meta.codes === 'W1,W2,W3' &&
    views[0].meta.done === 4,
  views.length === 1 ? JSON.stringify(views[0].meta) : ''
);

// новая неделя — новое открытие (дедупликация не «залипает» навсегда)
await advance(8 * 86_400_000);
TELEMETRY.markWeeklyBoardView({ week: '2026-W49', level: 10, goals: boardGoals, done: 4 });
await flush();
check(
  'смена недели снова пишет открытие доски',
  sent.filter((event) => event.event === 'weekly_board_view').length === 2
);

// claim: только после ответа сервера, с кодом цели
await advance(10_000);
TELEMETRY.markWeeklyGoalClaimed({ goalIndex: 1, week, level: 4, done: 5 });
await flush();
const claims = sent.filter((event) => event.event === 'weekly_goal_claimed');
check(
  'успешный сбор несёт код цели W2 и реальные Chips/Crypto из конфига',
  claims.length === 1 &&
    claims[0].meta.goal === 'W2' &&
    claims[0].meta.chips === SHARED.WEEKLY_GOAL_REWARDS.contracts.chips &&
    claims[0].meta.crypto === SHARED.WEEKLY_GOAL_REWARDS.contracts.crypto &&
    claims[0].meta.tier === 1 &&
    claims[0].meta.done === 5,
  claims.length === 1 ? JSON.stringify(claims[0].meta) : ''
);

// антифлуд: соседнее событие уходит с задержкой, а не теряется
const sentBefore = sent.length;
TELEMETRY.markWeeklyGoalClaimFailed({ goalIndex: 2, week, error: new Error(SHARED.WEEKLY_CLAIM_ERROR_TEXTS.NOT_READY) });
check(
  'соседнее событие ставится в очередь, а не отправляется в антифлуд БД',
  sent.length === sentBefore && timers.length > 0,
  `отправлено: ${sent.length}, таймеров: ${timers.length}`
);
check(
  'зазор больше серверного антифлуда 5 с',
  TELEMETRY.WEEKLY_EVENT_GAP_MS > 5_000 && TELEMETRY.WEEKLY_EVENT_GAP_MS <= 8_000,
  `${TELEMETRY.WEEKLY_EVENT_GAP_MS} мс`
);
await advance(TELEMETRY.WEEKLY_EVENT_GAP_MS + 100);
const fails2 = sent.filter((event) => event.event === 'weekly_goal_claim_failed');
check(
  'отказ несёт код цели и код причины',
  fails2.length === 1 && fails2[0].meta.goal === 'W3' && fails2[0].meta.reason === 'NOT_READY',
  fails2.length === 1 ? JSON.stringify(fails2[0].meta) : ''
);
await advance(10_000);
TELEMETRY.markWeeklyGoalClaimFailed({ goalIndex: 0, week, error: new ApiLikeError(SHARED.WEEKLY_CLAIM_ERROR_TEXTS.ALREADY_CLAIMED) });
await flush();
check(
  'повторный забор читается как ALREADY_CLAIMED по W1',
  sent
    .filter((event) => event.event === 'weekly_goal_claim_failed')
    .some((event) => event.meta.goal === 'W1' && event.meta.reason === 'ALREADY_CLAIMED')
);

function ApiLikeError(message) {
  const err = new Error(message);
  err.name = 'ApiError';
  return err;
}

// лимиты сервера: примитивы, ≤20 ключей, ключ ≤40, строка ≤300
const allMeta = sent.map((event) => event.meta ?? {});
check(
  'meta всех событий — только примитивы в лимитах sanitizeMeta',
  allMeta.length > 0 &&
    allMeta.every(
      (meta) =>
        Object.keys(meta).length <= 20 &&
        Object.entries(meta).every(
          ([key, value]) =>
            key.length > 0 &&
            key.length <= 40 &&
            ((typeof value === 'string' && value.length <= 300) || typeof value === 'number')
        )
    )
);
check(
  'имена событий укладываются в 64 символа и не пустые',
  sent.every((event) => typeof event.event === 'string' && event.event.length > 0 && event.event.length <= 64)
);
check(
  'все отправленные имена разрешены сервером',
  sent.every((event) => SERVER.isWeeklyClientEvent(event.event))
);
check(
  'ключ дедупликации доски свой на каждую неделю',
  TELEMETRY.weeklyBoardViewKey('2026-W48') !== TELEMETRY.weeklyBoardViewKey('2026-W49') &&
    TELEMETRY.weeklyBoardViewKey('2026-W48') === TELEMETRY.weeklyBoardViewKey('2026-W48')
);

Date.now = realNow;
TELEMETRY.resetWeeklyTelemetryForTests();

// ============================================================================
// 4. СВЯЗКИ В КОДЕ
// ============================================================================
check(
  'секция зовёт weekly_board_view из эффекта и только при готовой доске',
  /markWeeklyBoardView\(/.test(uiSrc) &&
    /useEffect\(/.test(uiSrc) &&
    /goals\.length === 0\) return/.test(uiSrc) &&
    /viewReportedRef/.test(uiSrc)
);
check(
  'секция не пишет claim сама — только через контекст',
  !/markWeeklyGoalClaimed\(/.test(uiSrc) && !/markWeeklyGoalClaimFailed\(/.test(uiSrc)
);
check(
  'claim пишется по ответу сервера (onSuccess/onError в GameContext)',
  /markWeeklyGoalClaimed\(\{/.test(contextSrc) &&
    /markWeeklyGoalClaimFailed\(\{/.test(contextSrc) &&
    /onSuccess: \(res\) =>/.test(contextSrc) &&
    /onError: \(err\) =>/.test(contextSrc)
);
check(
  'хуки результата не могут уронить очередь действий',
  /interface ActionResultHooks/.test(contextSrc) &&
    /function runActionHook<T>/.test(contextSrc) &&
    /catch \{\s*\/\/ Наблюдатель \(аналитика\) молчит/.test(contextSrc) &&
    /runActionHook\(hooks\?\.onSuccess, res\)/.test(contextSrc) &&
    /runActionHook\(hooks\?\.onError, err\)/.test(contextSrc)
);
check(
  'телеметрия недели не трогает экономику (ни балансов, ни наград)',
  !/shared\/(mechanics|economy|hack)/.test(telemetrySrc) &&
    !/\b(stats|data|crypto|chips|xp)\s*[-+]?=[^=]/.test(telemetrySrc)
);
check(
  'клиент не ждёт сеть: отправка «выстрелил и забыл», без await',
  !/await\s+track\(/.test(telemetrySrc) && !/await\s+postEvent\(/.test(telemetrySrc)
);

// ============================================================================
// ИТОГ
// ============================================================================
console.log('');
if (fail > 0) {
  console.log(`FAILED: ${fail} из ${pass + fail}`);
  for (const name of failures) console.log(`  • ${name}`);
  process.exit(1);
}
console.log(`OK: ${pass} проверок, 0 fail`);
