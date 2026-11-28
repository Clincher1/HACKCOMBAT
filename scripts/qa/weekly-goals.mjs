/**
 * HACKER KOMBAT — QA v2.0: «Недельные задания» (пакет E).
 * ----------------------------------------------------------------------------
 * Проверяем то, что нельзя увидеть глазами и легко сломать обратно:
 *
 *   1) КОНФИГ: три фиксированные цели, тиры, потолок награды (24 Chips + 4 Crypto
 *      за неделю) не выше трёх дней целей дня, никаких Data/XP в награде;
 *   2) НЕДЕЛЯ: ключ считается по игровым суткам (UTC+3), сброс в понедельник
 *      00:00 — воскресенье 23:59 и понедельник 00:00 попадают в разные недели;
 *   3) СБРОС: смена weekKey обнуляет прогресс, claimed и дни «серии»,
 *      недоделанное не переносится, накопительный счётчик трофея сохраняется;
 *   4) ОТКАЗЫ БЕЗ НАЧИСЛЕНИЯ: не выполнено / уже забрано / неделя сменилась —
 *      ни Chips, ни Crypto, ни счётчик, ни отметка claimed не меняются;
 *   5) АТОМАРНОСТЬ: двойной сбор даёт одну награду; успешный сбор пишет Chips,
 *      Crypto, отметку и счётчик одним состоянием; RPC 024 держит строку
 *      FOR UPDATE, выдаёт предметы ДО UPDATE баланса (ошибка откатывает всё);
 *   6) ТРОФЕЙ: счётчик накопительный и не сбрасывается через смены недель, на
 *      10-м задании выдаётся крипто-чип ровно один раз, дубликат не выдаётся,
 *      счётчик стоит на 10/10;
 *   7) ПОЛНЫЙ СБОР: третья цель выдаёт предмет с source='weekly';
 *   8) UI/РОУТ: секция на «Заданиях» ПОД магазином дня, data-qa, «7/10»,
 *      тап-таргеты ≥ 44 px, без hex, без новых вкладок и плиток.
 *
 * Запуск (нужен собранный api/_core.cjs: npm run build):
 *   node scripts/qa/weekly-goals.mjs
 */
import crypto from 'node:crypto';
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

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-weekly-goals-'));
process.chdir(sandbox);
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

let runtime = require(CORE);

const esbuild = require('esbuild');
function loadShared(entry) {
  const outfile = path.join(sandbox, `hk-${path.basename(entry)}-${process.pid}.mjs`);
  esbuild.buildSync({
    entryPoints: [path.join(REPO, entry)],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'error',
  });
  return import(pathToFileURL(outfile).href);
}

const WEEKLY = await loadShared('shared/weeklyGoals.config.ts');
const DAILY = await loadShared('shared/dailyGoals.config.ts');
const CONSUMABLES = await loadShared('shared/consumables.config.ts');

const realNow = Date.now;
let fakeNow = Date.parse('2026-11-28T09:00:00Z'); // суббота текущей недели
Date.now = () => fakeNow;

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

async function api(route, body = {}, seed = 'weekly-goals-qa') {
  const req = {
    url: `/api/${route}`,
    method: 'POST',
    headers: {
      host: 'localhost:5173',
      'x-demo-user-id': seed,
      'x-demo-username': 'WeeklyTester',
      'x-forwarded-for': '10.52.0.1',
    },
    body,
    socket: { remoteAddress: '127.0.0.1' },
    on() {},
  };
  const res = {
    statusCode: 200,
    payload: '',
    setHeader() {},
    end(chunk) {
      this.payload = chunk ?? '';
    },
  };
  await runtime.dispatchApiRequest(req, res);
  try {
    return { ...JSON.parse(res.payload), _status: res.statusCode };
  } catch {
    return { ok: false, error: String(res.payload), _status: res.statusCode };
  }
}

function reloadRuntime() {
  delete require.cache[require.resolve(CORE)];
  runtime = require(CORE);
  return runtime;
}

/** Гостевой tg-id выводится на сервере тем же sha256, что и в telegramAuth. */
function guestTgId(seed) {
  const digest = crypto.createHash('sha256').update(`hk-guest-sandbox:${seed}`).digest();
  return -(100_000_000 + (digest.readUInt32BE(0) % 800_000_000));
}

/** Прямая правка memory-fallback сейва: подготовка состояния, не проверка. */
function patchRow(seed, mutate) {
  const db = JSON.parse(fs.readFileSync('.local-db.json', 'utf8'));
  const tgId = guestTgId(seed);
  const row = db.playersByTgId[String(tgId)];
  if (!row) throw new Error(`В локальной БД нет гостя ${seed} (${tgId})`);
  mutate(row);
  fs.writeFileSync('.local-db.json', JSON.stringify(db));
  reloadRuntime();
  return row;
}

/** Сейв игрока из локальной БД (после сохранения движком). */
function savedRow(seed) {
  const db = JSON.parse(fs.readFileSync('.local-db.json', 'utf8'));
  return db.playersByTgId[String(guestTgId(seed))];
}

const board = (result) => result?.player?.stats?.weeklyGoals;
const goalIndex = (state, key) => state?.goals?.findIndex((goal) => goal.key === key) ?? -1;
const journal = () => JSON.parse(fs.readFileSync('.local-db.json', 'utf8')).itemDrops ?? [];
/** Журнал дропа конкретного игрока: он в локальной БД общий на всех гостей. */
const journalOf = (seed) => {
  const row = savedRow(seed);
  return journal().filter((drop) => drop.playerId === row.id);
};
const totals = (player) => {
  const map = {};
  for (const stack of player?.items ?? []) map[stack.key] = (map[stack.key] ?? 0) + (stack.qty ?? 0);
  return map;
};

/** Доска на конкретную неделю — заготовка состояния, а не проверка логики. */
function boardFor(weekKey, overrides = {}) {
  return {
    version: 1,
    weekKey,
    goals: [
      { key: 'hacks', target: 10, progress: 0, claimed: false, ...(overrides.hacks ?? {}) },
      { key: 'contracts', target: 8, progress: 0, claimed: false, ...(overrides.contracts ?? {}) },
      {
        key: 'active_days',
        target: 3,
        progress: 0,
        claimed: false,
        days: [],
        ...(overrides.active_days ?? {}),
      },
    ],
  };
}

async function seedPlayer(seed) {
  const init = await api('init', {}, seed);
  if (!init.ok) throw new Error(`init ${seed}: ${init.error}`);
  return init;
}

console.log('=== HACKER KOMBAT — QA v2.0: недельные задания ===\n');

// ============================================================================
// 1. КОНФИГ И БАЛАНС
// ============================================================================
const total = WEEKLY.weeklyGoalsTotalReward();
check(
  'конфиг: ровно три цели на неделю',
  WEEKLY.WEEKLY_GOALS_PER_WEEK === 3 && WEEKLY.WEEKLY_GOAL_POOL.length === 3,
  WEEKLY.WEEKLY_GOAL_POOL.join(',')
);
check(
  'конфиг: доска фиксированная (взломы, контракты, серия)',
  JSON.stringify([...WEEKLY.WEEKLY_GOAL_POOL]) === JSON.stringify(['hacks', 'contracts', 'active_days'])
);
check(
  'награда за неделю: 24 Чипа и 4 Crypto',
  total.chips === 24 && total.crypto === 4,
  `${total.chips} / ${total.crypto}`
);
check(
  'награда: ни Data, ни XP (правило 3 — никаких доходных множителей)',
  Object.keys(WEEKLY.WEEKLY_GOAL_REWARDS).every((key) => {
    const reward = WEEKLY.WEEKLY_GOAL_REWARDS[key];
    return (
      JSON.stringify(Object.keys(reward).sort()) === JSON.stringify(['chips', 'crypto']) &&
      reward.data === undefined &&
      reward.xp === undefined
    );
  })
);
check(
  'потолок: неделя не выше трёх дней целей дня',
  (() => {
    // День целей = три цели по 3–5 Чипов → 9–15. Три дня → 27–45. Недельные 24
    // должны укладываться в САМЫЙ ДЕШЁВЫЙ вариант, иначе потолок не соблюдён.
    const cheapestThreeDays = 3 * 3 * DAILY.DAILY_GOAL_CHIPS_MIN;
    const richestThreeDays = 3 * 3 * DAILY.DAILY_GOAL_CHIPS_MAX;
    return total.chips <= cheapestThreeDays && total.chips <= richestThreeDays;
  })(),
  `${total.chips} ≤ ${3 * 3 * DAILY.DAILY_GOAL_CHIPS_MIN}`
);
check(
  'потолок: Crypto за неделю не больше трёх дней целей',
  total.crypto <= 9 * DAILY.DAILY_GOAL_CRYPTO_REWARD,
  `${total.crypto} ≤ ${9 * DAILY.DAILY_GOAL_CRYPTO_REWARD}`
);
check(
  'серия — самая ценная цель недели',
  WEEKLY.WEEKLY_GOAL_REWARDS.active_days.chips >
    WEEKLY.WEEKLY_GOAL_REWARDS.contracts.chips &&
    WEEKLY.WEEKLY_GOAL_REWARDS.active_days.chips >
      WEEKLY.WEEKLY_GOAL_REWARDS.hacks.chips
);
check(
  'тиры: те же границы, что у целей дня (1–9 / 10–19 / 20+)',
  WEEKLY.weeklyGoalTierIndex(1) === 0 &&
    WEEKLY.weeklyGoalTierIndex(9) === 0 &&
    WEEKLY.weeklyGoalTierIndex(10) === 1 &&
    WEEKLY.weeklyGoalTierIndex(19) === 1 &&
    WEEKLY.weeklyGoalTierIndex(20) === 2 &&
    WEEKLY.WEEKLY_GOAL_TIERS.length === 3
);
check(
  'таргеты по тирам: 10/16/24 взлома, 8/12/16 контрактов, 3/4/5 дней',
  JSON.stringify(WEEKLY.WEEKLY_GOAL_TARGETS.hacks) === JSON.stringify([10, 16, 24]) &&
    JSON.stringify(WEEKLY.WEEKLY_GOAL_TARGETS.contracts) === JSON.stringify([8, 12, 16]) &&
    JSON.stringify(WEEKLY.WEEKLY_GOAL_TARGETS.active_days) === JSON.stringify([3, 4, 5])
);
check(
  'таргеты: объём недели требует нескольких дней, а не одного вечера',
  WEEKLY.WEEKLY_GOAL_TARGETS.hacks[0] > DAILY.DAILY_GOAL_TARGETS.hacks[0] * 3 &&
    WEEKLY.WEEKLY_GOAL_TARGETS.contracts[0] >= DAILY.DAILY_GOAL_TARGETS.contracts[0] * 3
);
check(
  'доска собирается из конфига: таргеты и нулевой прогресс',
  (() => {
    const goals = WEEKLY.buildWeeklyGoalsBoard(1);
    return (
      goals.length === 3 &&
      goals.every((goal) => goal.progress === 0 && goal.claimed === false) &&
      goals[0].target === 10 &&
      goals[1].target === 8 &&
      goals[2].target === 3 &&
      Array.isArray(goals[2].days)
    );
  })()
);

// ============================================================================
// 2. КЛЮЧ НЕДЕЛИ: UTC+3, СБРОС В ПОНЕДЕЛЬНИК
// ============================================================================
const mondayKey = WEEKLY.getGameWeekKey(Date.parse('2026-11-23T00:00:00+03:00'));
const sundayKey = WEEKLY.getGameWeekKey(Date.parse('2026-11-29T23:59:00+03:00'));
const prevSundayKey = WEEKLY.getGameWeekKey(Date.parse('2026-11-22T23:59:00+03:00'));
check(
  'неделя: понедельник 00:00 и воскресенье 23:59 — одна и та же неделя',
  mondayKey === sundayKey && /^\d{4}-W\d{2}$/.test(mondayKey),
  mondayKey
);
check(
  'неделя: воскресенье 23:59 и понедельник 00:00 — разные недели',
  prevSundayKey !== mondayKey,
  `${prevSundayKey} → ${mondayKey}`
);
check(
  'неделя: границы [Monday 00:00 MSK, +7 дней)',
  (() => {
    const bounds = WEEKLY.getGameWeekBoundsMs(Date.parse('2026-11-25T12:00:00Z'));
    return (
      bounds.start === Date.parse('2026-11-22T21:00:00Z') &&
      bounds.end - bounds.start === 7 * 86_400_000
    );
  })()
);

// ============================================================================
// 3. ЖИВОЙ ДВИЖОК: доска создаётся сама, прогресс идёт от действий
// ============================================================================
const fresh = await seedPlayer('weekly-fresh');
const freshBoard = board(fresh);
check(
  'доска: создалась при первом init без миграции данных',
  freshBoard?.goals?.length === 3 && freshBoard.weekKey === WEEKLY.getGameWeekKey(),
  freshBoard?.weekKey
);
check(
  'доска: у нового игрока таргеты первого тира и нулевой прогресс',
  freshBoard.goals.every((goal) => goal.progress === 0 && goal.claimed === false) &&
    freshBoard.goals[goalIndex(freshBoard, 'hacks')].target === 10,
  freshBoard.goals.map((goal) => `${goal.key}:${goal.progress}/${goal.target}`).join(' ')
);
check(
  'доска: счётчик трофея приходит нулём, а не undefined',
  fresh.player?.stats?.weeklyGoalsDone === 0
);

// Тапы: активный день «серии» засчитывается один раз в сутки.
const tapsFirst = await api('click', { clicks: 30 }, 'weekly-fresh');
const daysAfterFirstTaps = board(tapsFirst).goals[goalIndex(board(tapsFirst), 'active_days')];
const tapsSecond = await api('click', { clicks: 30 }, 'weekly-fresh');
const daysAfterSecondTaps = board(tapsSecond).goals[goalIndex(board(tapsSecond), 'active_days')];
check(
  'серия: подтверждённые тапы отмечают активный день',
  daysAfterFirstTaps.progress === 1 && daysAfterFirstTaps.days.length === 1,
  daysAfterFirstTaps.days.join(',')
);
check(
  'серия: второй батч тапов в тот же день не добавляет день',
  daysAfterSecondTaps.progress === 1 && daysAfterSecondTaps.days.length === 1
);
check(
  'серия: тапы не двигают объёмные цели',
  board(tapsSecond).goals[goalIndex(board(tapsSecond), 'hacks')].progress === 0 &&
    board(tapsSecond).goals[goalIndex(board(tapsSecond), 'contracts')].progress === 0
);

// Взлом: успешная сессия двигает недельную цель на 1.
const hackStart = await api('hacks', { action: 'start', difficulty: 'easy' }, 'weekly-fresh');
const hackSessionId = hackStart.player?.stats?.hackSession?.id;
check('прогресс: сессия взлома стартует для QA', hackStart.ok === true && Boolean(hackSessionId), hackStart.error);
fakeNow += 31_000;
const hackFinish = await api(
  'hacks',
  { action: 'finish', sessionId: hackSessionId, safeHits: 1, trapHits: 0 },
  'weekly-fresh'
);
check(
  'прогресс: успешный взлом двигает недельную цель hacks на 1',
  board(hackFinish).goals[goalIndex(board(hackFinish), 'hacks')].progress === 1,
  board(hackFinish).goals[goalIndex(board(hackFinish), 'hacks')].progress
);

// Контракт: успешный финиш двигает недельную цель contracts на 1.
const missionStart = await api(
  'missions',
  { action: 'start', missionKey: hackFinish.player?.availableMissionKeys?.[0] },
  'weekly-fresh'
);
const mission = missionStart.player?.activeMissions?.[0];
check('прогресс: контракт стартует для QA', missionStart.ok === true && Boolean(mission), missionStart.error);
const contractsBefore = board(missionStart).goals[goalIndex(board(missionStart), 'contracts')].progress;
fakeNow = new Date(mission.finishAt).getTime() + 5_000;
const realRandom = Math.random;
Math.random = () => 0; // гарантированный успех контракта
let missionClaim;
try {
  missionClaim = await api('missions', { action: 'claim', missionId: mission.id }, 'weekly-fresh');
} finally {
  Math.random = realRandom;
}
check('прогресс: контракт закрывается для QA', missionClaim.ok === true, missionClaim.error);
const contractsAfter = board(missionClaim).goals[goalIndex(board(missionClaim), 'contracts')].progress;
check(
  'прогресс: успешный контракт двигает недельную цель contracts',
  contractsAfter === contractsBefore + 1,
  `${contractsBefore} → ${contractsAfter}`
);

// ============================================================================
// 4. ОТКАЗЫ БЕЗ НАЧИСЛЕНИЯ
// ============================================================================
// Важно: sync при каждом запросе может начислять фоновые бонусы (крипто за
// стрик, оффлайн и т.п.), поэтому сравниваем НЕ абсолютные числа, а дельту
// относительно базовой линии, снятой сразу после подготовки сейва.
async function settle(seed) {
  const init = await api('init', {}, seed);
  if (!init.ok) throw new Error(`init ${seed}: ${init.error}`);
  return { chips: init.player.chips, crypto: init.player.crypto, done: init.player.stats.weeklyGoalsDone ?? 0 };
}

const notReadySeed = 'weekly-not-ready';
await seedPlayer(notReadySeed);
patchRow(notReadySeed, (row) => {
  row.chips = 10;
  row.crypto = 5;
  row.stats.weeklyGoals = boardFor(WEEKLY.getGameWeekKey(), { hacks: { progress: 3 } });
  row.stats.weeklyGoalsDone = 0;
});
const notReadyBase = await settle(notReadySeed);
const notReadyClaim = await api('weekly-goals', { action: 'claim', goalIndex: 0 }, notReadySeed);
check('отказ: невыполненную цель забрать нельзя', notReadyClaim.ok === false, notReadyClaim.error ?? '');
check(
  'отказ: невыполненная цель не начисляет Chips/Crypto и не двигает счётчик',
  savedRow(notReadySeed).chips === notReadyBase.chips &&
    savedRow(notReadySeed).crypto === notReadyBase.crypto &&
    (savedRow(notReadySeed).stats.weeklyGoalsDone ?? 0) === notReadyBase.done &&
    savedRow(notReadySeed).stats.weeklyGoals.goals[0].claimed === false,
  `chips ${savedRow(notReadySeed).chips}, crypto ${savedRow(notReadySeed).crypto}`
);

const readySeed = 'weekly-ready';
await seedPlayer(readySeed);
patchRow(readySeed, (row) => {
  row.chips = 10;
  row.crypto = 5;
  row.stats.weeklyGoals = boardFor(WEEKLY.getGameWeekKey(), { hacks: { progress: 10 } });
  row.stats.weeklyGoalsDone = 2;
});
const readyBase = await settle(readySeed);
const firstClaim = await api('weekly-goals', { action: 'claim', goalIndex: 0 }, readySeed);
check('сбор: готовая цель собирается', firstClaim.ok === true, firstClaim.error ?? '');
check(
  'сбор: начислено ровно +6 Чипов и +1 Crypto',
  firstClaim.player.chips === readyBase.chips + 6 && firstClaim.player.crypto === readyBase.crypto + 1,
  `${readyBase.chips} → ${firstClaim.player?.chips}, ${readyBase.crypto} → ${firstClaim.player?.crypto}`
);
check('сбор: цель помечена забранной', board(firstClaim).goals[0].claimed === true);
check('сбор: счётчик трофея вырос до 3', firstClaim.player.stats.weeklyGoalsDone === 3);
check(
  'сбор: без полного набора предмет не выдаётся',
  (firstClaim.player.items ?? []).length === 0 && journalOf(readySeed).length === 0,
  JSON.stringify(journalOf(readySeed).map((drop) => drop.key))
);
check(
  'сбор: уведомление с наградой и счётчиком',
  (firstClaim.alerts ?? []).some((a) => /Недельная цель закрыта/.test(String(a.title)))
);

const readyAfterFirst = { chips: firstClaim.player.chips, crypto: firstClaim.player.crypto };
const secondClaim = await api('weekly-goals', { action: 'claim', goalIndex: 0 }, readySeed);
check('отказ: повторный сбор той же цели отклонён', secondClaim.ok === false, secondClaim.error ?? '');
check(
  'отказ: повтор не начислил ни Чипов, ни Crypto, ни счётчика',
  savedRow(readySeed).chips === readyAfterFirst.chips &&
    savedRow(readySeed).crypto === readyAfterFirst.crypto &&
    savedRow(readySeed).stats.weeklyGoalsDone === 3,
  `${savedRow(readySeed).chips} / ${savedRow(readySeed).crypto} / ${savedRow(readySeed).stats.weeklyGoalsDone}`
);

// Неделя сменилась: доска пересобралась, старые индексы не дают награду.
const oldWeek = WEEKLY.getGameWeekKey(Date.parse('2026-11-20T09:00:00Z'));
check(
  'подготовка: прошлая неделя отличается от текущей',
  oldWeek !== WEEKLY.getGameWeekKey(),
  `${oldWeek} → ${WEEKLY.getGameWeekKey()}`
);
const shiftSeed = 'weekly-shift';
await seedPlayer(shiftSeed);
patchRow(shiftSeed, (row) => {
  row.chips = 40;
  row.crypto = 7;
  row.stats.weeklyGoalsDone = 4;
  row.stats.weeklyGoals = boardFor(oldWeek, {
    hacks: { progress: 10, claimed: false },
    contracts: { progress: 8, claimed: true },
    active_days: { progress: 3, days: ['2026-11-16', '2026-11-17', '2026-11-19'] },
  });
});
const shiftedInit = await api('init', {}, shiftSeed);
const shiftedBoard = board(shiftedInit);
check(
  'сброс: новая неделя пересобрала доску текущим ключом',
  shiftedBoard.weekKey === WEEKLY.getGameWeekKey(),
  shiftedBoard.weekKey
);
check(
  'сброс: прогресс обнулён, claimed снят, дни серии очищены',
  shiftedBoard.goals.every((goal) => goal.progress === 0 && goal.claimed === false) &&
    (shiftedBoard.goals[goalIndex(shiftedBoard, 'active_days')].days ?? []).length === 0
);
check(
  'сброс: накопительный счётчик трофея НЕ обнулился',
  shiftedInit.player.stats.weeklyGoalsDone === 4,
  shiftedInit.player.stats.weeklyGoalsDone
);
const shiftBase = { chips: shiftedInit.player.chips, crypto: shiftedInit.player.crypto };
const staleClaim = await api('weekly-goals', { action: 'claim', goalIndex: 0 }, shiftSeed);
check('отказ: после смены недели цель снова не выполнена', staleClaim.ok === false, staleClaim.error ?? '');
check(
  'отказ: после смены недели ничего не начислено и ничего не перенесено',
  savedRow(shiftSeed).chips === shiftBase.chips &&
    savedRow(shiftSeed).crypto === shiftBase.crypto &&
    savedRow(shiftSeed).stats.weeklyGoalsDone === 4 &&
    savedRow(shiftSeed).stats.weeklyGoals.weekKey === WEEKLY.getGameWeekKey(),
  `${shiftBase.chips} / ${shiftBase.crypto}`
);

// ============================================================================
// 5. ТРОФЕЙ: накопительный счётчик и крипто-чип на 10-м задании
// ============================================================================
const chipKey = CONSUMABLES.CRYPTO_CHIP_ITEM_KEY;
const trophySeed = 'weekly-trophy';
await seedPlayer(trophySeed);
patchRow(trophySeed, (row) => {
  row.chips = 0;
  row.crypto = 0;
  row.items = {};
  row.stats.weeklyGoals = boardFor(WEEKLY.getGameWeekKey(), { hacks: { progress: 10 } });
  row.stats.weeklyGoalsDone = 9;
});
const trophyClaim = await api('weekly-goals', { action: 'claim', goalIndex: 0 }, trophySeed);
check('трофей: десятое задание собрано', trophyClaim.ok === true, trophyClaim.error ?? '');
check(
  'трофей: счётчик дошёл до 10 и остановился на пороге',
  trophyClaim.player.stats.weeklyGoalsDone === 10,
  trophyClaim.player.stats.weeklyGoalsDone
);
check(
  'трофей: крипто-чип выдан ровно один раз',
  totals(trophyClaim.player)[chipKey] === 1,
  JSON.stringify(totals(trophyClaim.player))
);
check(
  'трофей: в журнале дропа источник weekly',
  journal().some((drop) => drop.key === chipKey && drop.source === 'weekly'),
  JSON.stringify(journal().map((drop) => `${drop.key}:${drop.source}`))
);
check(
  'трофей: отдельное уведомление об трофее',
  (trophyClaim.alerts ?? []).some((a) => /Трофей: крипто-чип/.test(String(a.title)))
);

// Дубль: чип уже есть, счётчик на 10 — второй экземпляр не выдаётся.
const dupSeed = 'weekly-trophy-own';
const stamp = new Date(fakeNow).toISOString();
await seedPlayer(dupSeed);
patchRow(dupSeed, (row) => {
  row.chips = 0;
  row.crypto = 0;
  row.items = { [chipKey]: { key: chipKey, qty: 1, firstAcquiredAt: stamp, updatedAt: stamp } };
  row.stats.weeklyGoals = boardFor(WEEKLY.getGameWeekKey(), { hacks: { progress: 10 } });
  row.stats.weeklyGoalsDone = 10;
});
const dupClaim = await api('weekly-goals', { action: 'claim', goalIndex: 0 }, dupSeed);
check('дубль: обычная награда за цель всё равно выдаётся', dupClaim.ok === true, dupClaim.error ?? '');
check(
  'дубль: второго крипто-чипа нет',
  totals(dupClaim.player)[chipKey] === 1,
  JSON.stringify(totals(dupClaim.player))
);
check(
  'дубль: счётчик стоит на 10/10 и не переполняется',
  dupClaim.player.stats.weeklyGoalsDone === 10,
  dupClaim.player.stats.weeklyGoalsDone
);
check(
  'дубль: компенсации нет — Чипы только за цель (+6), Data не начислена',
  dupClaim.player.chips === 6 && dupClaim.player.crypto === 1,
  `${dupClaim.player.chips} / ${dupClaim.player.crypto}`
);

// Счётчик не сбрасывается второй сменой недели подряд.
const carrySeed = 'weekly-carry';
await seedPlayer(carrySeed);
patchRow(carrySeed, (row) => {
  row.stats.weeklyGoalsDone = 9;
  row.stats.weeklyGoals = boardFor(oldWeek, { hacks: { progress: 10, claimed: true } });
});
const carryInit = await api('init', {}, 'weekly-carry');
check(
  'трофей: счётчик пережил смену недели (9 остаётся 9)',
  carryInit.player.stats.weeklyGoalsDone === 9 && board(carryInit).weekKey === WEEKLY.getGameWeekKey(),
  carryInit.player.stats.weeklyGoalsDone
);

// ============================================================================
// 6. ПОЛНЫЙ СБОР НЕДЕЛИ: предмет source='weekly'
// ============================================================================
const fullSeed = 'weekly-full';
await seedPlayer(fullSeed);
patchRow(fullSeed, (row) => {
  row.chips = 0;
  row.crypto = 0;
  row.items = {};
  row.stats.weeklyGoalsDone = 0;
  row.stats.weeklyGoals = boardFor(WEEKLY.getGameWeekKey(), {
    hacks: { progress: 10, claimed: true },
    contracts: { progress: 8, claimed: true },
    active_days: { progress: 3, days: ['2026-11-23', '2026-11-25', '2026-11-27'] },
  });
});
const fullClaim = await api('weekly-goals', { action: 'claim', goalIndex: 2 }, fullSeed);
check('полный сбор: третья цель собирается', fullClaim.ok === true, fullClaim.error ?? '');
check(
  'полный сбор: выдан предмет с источником weekly',
  (fullClaim.player.items ?? []).length === 1 &&
    journalOf(fullSeed).length === 1 &&
    journalOf(fullSeed)[0].source === 'weekly' &&
    journalOf(fullSeed)[0].outcome === 'full_collect',
  JSON.stringify(journalOf(fullSeed).map((drop) => `${drop.key}:${drop.source}:${drop.outcome}`))
);
check(
  'полный сбор: награда серии +10 Чипов и +2 Crypto',
  fullClaim.player.chips === 10 && fullClaim.player.crypto === 2,
  `${fullClaim.player.chips} / ${fullClaim.player.crypto}`
);

// ============================================================================
// 7. АТОМАРНОСТЬ
// ============================================================================
const atomicSeed = 'weekly-atomic';
await seedPlayer(atomicSeed);
patchRow(atomicSeed, (row) => {
  row.chips = 3;
  row.crypto = 1;
  row.stats.weeklyGoalsDone = 0;
  row.stats.weeklyGoals = boardFor(WEEKLY.getGameWeekKey(), { hacks: { progress: 10 } });
});
const atomicBase = await settle(atomicSeed);
const [claimA, claimB] = await Promise.all([
  api('weekly-goals', { action: 'claim', goalIndex: 0 }, atomicSeed),
  api('weekly-goals', { action: 'claim', goalIndex: 0 }, atomicSeed),
]);
const atomRow = savedRow(atomicSeed);
check(
  'атомарность: два параллельных сбора дают ровно одну награду',
  [claimA.ok, claimB.ok].filter(Boolean).length === 1,
  `${claimA.ok ? 'A ok' : 'A err'} / ${claimB.ok ? 'B ok' : 'B err'}`
);
check(
  'атомарность: награда начислена один раз (+6 Чипов, +1 Crypto)',
  atomRow.chips === atomicBase.chips + 6 && atomRow.crypto === atomicBase.crypto + 1,
  `${atomicBase.chips} → ${atomRow.chips}, ${atomicBase.crypto} → ${atomRow.crypto}`
);
check(
  'атомарность: в сейве одно claimed и счётчик 1',
  atomRow.stats.weeklyGoalsDone === 1 &&
    atomRow.stats.weeklyGoals.goals.filter((goal) => goal.claimed).length === 1,
  `done ${atomRow.stats.weeklyGoalsDone}`
);

// ============================================================================
// 8. МИГРАЦИЯ 024 И СЕРВЕРНЫЙ КОД
// ============================================================================
const migration = fs.readFileSync(path.join(REPO, 'supabase/migrations/024_weekly_goals.sql'), 'utf8');
check(
  'миграция 024: CHECK источника расширяется, а не пересоздаётся таблица',
  /DROP CONSTRAINT IF EXISTS item_drops_source_check/.test(migration) &&
    /CREATE TABLE/i.test(migration) === false &&
    /DROP TABLE/i.test(migration) === false
);
check(
  'миграция 024: старые источники остались, добавлен weekly',
  /CHECK \(source IN \('hack', 'mission', 'level', 'daily', 'weekly'\)\)/.test(migration)
);
check(
  'миграция 024: grant_item принимает weekly',
  /IF p_source IS NULL OR p_source NOT IN \('hack', 'mission', 'level', 'daily', 'weekly'\)/.test(migration)
);
check(
  'миграция 024: claim_weekly_goal держит строку FOR UPDATE',
  /FROM public\.players WHERE id = p_player_id FOR UPDATE/.test(migration)
);
check(
  'миграция 024: проверяет неделю, готовность и claimed',
  /WEEKLY_GOAL_WEEK_CHANGED/.test(migration) &&
    /WEEKLY_GOAL_NOT_READY/.test(migration) &&
    /WEEKLY_GOAL_ALREADY_CLAIMED/.test(migration)
);
check(
  'миграция 024: предметы выдаются ДО единого UPDATE баланса (ошибка откатывает всё)',
  (() => {
    const grantItem = migration.indexOf("v_qty := public.grant_item(p_player_id, p_item_key, 'weekly'");
    const trophy = migration.indexOf('v_trophy_qty := public.grant_item');
    const update = migration.indexOf('UPDATE public.players');
    return grantItem > 0 && trophy > 0 && update > grantItem && update > trophy;
  })()
);
check(
  'миграция 024: трофей проверяет владение, чтобы не выдать дубль',
  /FROM public\.player_items\s+WHERE player_id = p_player_id AND item_key = v_trophy_key/.test(migration)
);
check(
  'миграция 024: суммы Чипов/Crypto ограничены сверху',
  /p_chips IS NULL OR p_chips < 0 OR p_chips > 20/.test(migration) &&
    /p_crypto IS NULL OR p_crypto < 0 OR p_crypto > 5/.test(migration)
);
check(
  'миграция 024: права только service_role',
  /GRANT EXECUTE ON FUNCTION public\.claim_weekly_goal[\s\S]*TO service_role;/.test(migration) &&
    /REVOKE ALL ON FUNCTION public\.claim_weekly_goal[\s\S]*FROM PUBLIC, anon, authenticated;/.test(migration)
);
check(
  'движок: счётчик трофея в белом списке normalizeStats',
  (() => {
    const engine = fs.readFileSync(path.join(REPO, 'api/_lib/gameEngine.ts'), 'utf8');
    return (
      /weeklyGoals: normalizeWeeklyGoalsState\(src\.weeklyGoals\)/.test(engine) &&
      /weeklyGoalsDone: Math\.max\(/.test(engine)
    );
  })()
);
check(
  'движок: недельный прогресс двигается только серверными событиями',
  (() => {
    const engine = fs.readFileSync(path.join(REPO, 'api/_lib/gameEngine.ts'), 'utf8');
    return (
      /incrementWeeklyGoalProgress\(record, 'hacks', 1\)/.test(engine) &&
      /incrementWeeklyGoalProgress\(record, 'contracts', 1\)/.test(engine) &&
      /markWeeklyActiveDay\(record\)/.test(engine)
    );
  })()
);
check(
  'движок: локальный режим откатывает награду, если выдача предмета упала',
  (() => {
    const engine = fs.readFileSync(path.join(REPO, 'api/_lib/gameEngine.ts'), 'utf8');
    return /record\.chips = before\.chips;/.test(engine) && /goal\.claimed = before\.claimed;/.test(engine);
  })()
);

// ============================================================================
// 9. РОУТ, КЛИЕНТ, UI
// ============================================================================
const route = fs.readFileSync(path.join(REPO, 'api/_routes/weekly-goals.ts'), 'utf8');
check(
  'роут: POST /api/weekly-goals только с action=claim и индексом 0–2',
  /req\.method !== 'POST'/.test(route) &&
    /body\.action !== 'claim'/.test(route) &&
    /goalIndex < 0 \|\| goalIndex > 2/.test(route)
);
check(
  'роут: зарегистрирован в api/_router.ts',
  /weekly-goals': weeklyGoals/.test(fs.readFileSync(path.join(REPO, 'api/_router.ts'), 'utf8'))
);
check(
  'клиент: метод claimWeeklyGoal в src/lib/api.ts',
  /claimWeeklyGoal: \(goalIndex: number, clicks = 0\)/.test(fs.readFileSync(path.join(REPO, 'src/lib/api.ts'), 'utf8')) &&
    /'\/api\/weekly-goals'/.test(fs.readFileSync(path.join(REPO, 'src/lib/api.ts'), 'utf8'))
);

const ui = fs.readFileSync(path.join(REPO, 'src/components/WeeklyGoalsSection.tsx'), 'utf8');
const page = fs.readFileSync(path.join(REPO, 'src/pages/TasksPage.tsx'), 'utf8');
check(
  'UI: секция подключена на «Задания» ПОД магазином дня',
  (() => {
    const shop = page.indexOf('<BoosterShopSection />');
    const weekly = page.indexOf('<WeeklyGoalsSection />');
    const goals = page.indexOf('<DailyGoalsSection');
    return goals > 0 && shop > goals && weekly > shop;
  })()
);
check(
  'UI: data-qa по конвенции (секция, карточка, кнопка, трофей)',
  /data-qa="weekly-goals"/.test(ui) &&
    /data-qa=\{`weekly-goal-\$\{goal\.key\}`\}/.test(ui) &&
    /data-qa=\{`weekly-goal-claim-\$\{goal\.key\}`\}/.test(ui) &&
    /data-qa="weekly-trophy"/.test(ui) &&
    /data-qa="weekly-reset"/.test(ui)
);
check(
  'UI: «7/10» читается из серверного счётчика, а не считается на клиенте',
  /weeklyGoalsDone/.test(ui) && /\{capped\}\/\{WEEKLY_TROPHY_GOALS\}/.test(ui)
);
check(
  'UI: табло прогресса и кнопка ≥ 44 px',
  /min-h-\[44px\]/.test(ui) &&
    /goal\.progress/.test(ui) &&
    /goal\.target/.test(ui)
);
check('UI: без хардкод-hex (только токены темы)', !/#[0-9a-f]{3,8}/i.test(ui));
check(
  'размещение: новых плиток на столе и вкладок в сторе нет',
  !/weekly/i.test(fs.readFileSync(path.join(REPO, 'src/pages/DeskPage.tsx'), 'utf8'))
);

// ============================================================================
// ИТОГ
// ============================================================================
Date.now = realNow;
console.log('');
if (fail > 0) {
  console.log(`FAILED: ${fail} из ${pass + fail}`);
  for (const name of failures) console.log(`  • ${name}`);
  process.exit(1);
}
console.log(`OK: ${pass} проверок, 0 fail`);
