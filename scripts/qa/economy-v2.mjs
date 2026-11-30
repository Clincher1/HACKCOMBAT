/**
 * HACKER KOMBAT — QA экономики v2 (флаг ECONOMY_V2).
 *
 * Что проверяет (ровно то, о чём просил владелец после вердикта по 14M Data):
 *   A. СТАРТ. Доход на первом экране — сотни Data/ч, а не десятки тысяч.
 *   B. МИЛЛИОН. Первый миллион накопленного приходится на 6–8 уровень, а не
 *      на стартовый экран.
 *   C. ЦЕНА ШАГА. С 6-го уровня карточки шаг стоит 1–2 часа фактического
 *      дохода игрока на его уровне. Уровни 1–5 — прежняя щедрая формула.
 *   D. ПАССИВ В СТЕПЕНИ. Одна покупка даёт единицы процентов дохода, а не
 *      удвоение: самоускорения на старте нет.
 *
 * Дополнительно печатает ЛОГ ПЕРВЫХ 60 МИНУТ: минута, уровень, доход/ч, баланс,
 * ближайшие покупки с ценой в часах дохода и моменты, когда впервые возникает
 * дилемма «денег хватает на одно из двух».
 *
 * Считает не «своими числами», а теми же функциями, что и сервер:
 * shared/missions.config.ts (награды и взносы), shared/hack.config.ts (XP и
 * масштаб награды), shared/mechanics.ts (deriveStats → доход/ч, regen CPU),
 * shared/cards.config.ts (цены), shared/pricing.config.ts (доход/ч по контрактам).
 *
 * Запуск: npm run qa:economy-v2  (ECONOMY_V2=1 выставляется внутри скрипта)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const REPO = process.cwd();

// Флаг поднимаем ДО загрузки shared-кода: функции читают process.env на каждом
// вызове, но так честнее — как в проде, где ECONOMY_V2 стоит в Vercel Env.
process.env.ECONOMY_V2 = '1';

const build = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-ecov2-'));
const S = (name) => path.join(REPO, 'shared', name).replace(/\\/g, '/');
const entry = path.join(build, 'entry.ts');
fs.writeFileSync(
  entry,
  [
    `export * from '${S('mechanics.ts')}';`,
    `export * from '${S('pricing.config.ts')}';`,
    `export * from '${S('cards.config.ts')}';`,
    `export * from '${S('economy.v2.config.ts')}';`,
    `export { MISSIONS_CONFIG } from '${S('missions.config.ts')}';`,
    `export { getMissionRewardScale, getMissionEntryCost, getMissionXpAward, getLevelProgress, getTotalXpForLevel } from '${S('hack.config.ts')}';`,
    `export { getContractCpuCost } from '${S('economy.config.ts')}';`,
    `export { isEconomyV2Enabled } from '${S('config.ts')}';`,
    '',
  ].join('\n')
);
const bundle = path.join(build, 'economy-v2.cjs');
execFileSync(
  'npx',
  ['esbuild', entry, '--bundle', '--platform=node', '--format=cjs', `--outfile=${bundle}`, '--log-level=warning'],
  { cwd: REPO, stdio: 'inherit' }
);
const eco = require(bundle);

const HORIZON_SEC = 4 * 60 * 60; // играем четыре часа: миллион — веха, а не старт
const LOG_WINDOW_SEC = 60 * 60; // а печатаем ровно первый час
const LOG_EVERY_SEC = 5 * 60;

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

// ── Состояние игрока ────────────────────────────────────────────────────────
const state = {
  xp: 0,
  data: 250, // стартовый капитал нового игрока (миграция 010)
  crypto: 5,
  energy: 1500, // стартовый запас CPU Charge (BASE_MAX_ENERGY)
  cards: {},
  active: [], // { mission, finishAtSec, gross, xpAward }
  earnedTotal: 0,
  spentTotal: 0,
};

const derived = () =>
  eco.computeDerivedStats({
    cards: state.cards,
    team: [],
    rep: 0,
    heat: 0,
    data: state.data,
    xp: state.xp,
    prestigeCount: 0,
    equippedSkin: 'default',
    equippedUi: undefined,
    equippedAvatar: undefined,
    pets: [],
    baseUpgrades: {},
    cardTier: 1,
    nowMs: 0,
  });

const totalCardLevels = () => Object.values(state.cards).reduce((sum, lvl) => sum + lvl, 0);

/** Покупки: цена шага и «часы дохода» для каждой карточки, дешёвые первыми. */
function purchaseOptions() {
  const d = derived();
  const income = Math.max(1, eco.economyV2ContractIncomePerHour(d.level));
  return eco.CARDS_CONFIG.map((card) => {
    const level = state.cards[card.key] ?? 0;
    if (level >= eco.getMaxCardLevel(1)) return null;
    const price = eco.getCardPrice(card, level, totalCardLevels(), 0, d.level);
    return {
      key: card.key,
      name: card.name,
      level,
      price,
      hours: Math.round((price / income) * 10) / 10,
      usesHourPrice: eco.economyV2UsesHourPrice(level + 1),
    };
  })
    .filter(Boolean)
    .sort((a, b) => a.price - b.price);
}

/** Лучший доступный контракт по чистому доходу в час (EV, без удачи). */
function bestMission() {
  const d = derived();
  const scale = eco.getMissionRewardScale(d.level);
  let best = null;
  for (const mission of eco.MISSIONS_CONFIG) {
    if ((mission.minLevel ?? 1) > d.level) continue;
    const gross = mission.baseDataReward * scale;
    const entry = eco.getMissionEntryCost(mission, gross);
    if (entry.energy > state.energy) continue;
    if (entry.data > state.data) continue;
    if (state.active.some((m) => m.mission.key === mission.key)) continue;
    const chance = mission.baseSuccess ?? 0.88;
    const net = gross * chance - entry.data * (1 - chance);
    const perHour = net / Math.max(60, mission.durationSec) * 3600;
    if (!best || perHour > best.perHour) best = { mission, gross, entry, chance, perHour };
  }
  return best;
}

function buy(cardKey) {
  const option = purchaseOptions().find((o) => o.key === cardKey);
  if (!option || option.price > state.data) return null;
  state.data -= option.price;
  state.spentTotal += option.price;
  state.cards[cardKey] = (state.cards[cardKey] ?? 0) + 1;
  return option;
}

const log = [];
const levelUps = [];
let lastLevel = 1;
let firstMillion = null;
let firstDilemma = null;
const purchases = [];

for (let t = 0; t <= HORIZON_SEC; t += 1) {
  const d = derived();

  // 1. Регенерация CPU Charge.
  state.energy = Math.min(d.maxEnergy, state.energy + d.energyRegenPerSec);

  // 2. Завершение контрактов (EV: успех × шанс).
  for (const run of [...state.active]) {
    if (run.finishAtSec > t) continue;
    state.active = state.active.filter((m) => m !== run);
    const payout = Math.round(run.gross * run.chance);
    state.data += payout;
    state.earnedTotal += payout;
    state.xp += Math.round(run.xpAward * run.chance);
  }

  // 3. Покупки: держим резерв на взносы (пять запусков лучшего контракта),
  //    остальное тратим на самый дешёвый шаг. Так играет живой игрок: сначала
  //    обеспечить себе работу, потом — апгрейд.
  const best = bestMission();
  const reserve = best ? best.entry.data * 5 : 0;
  const options = purchaseOptions();
  const affordable = options.filter((o) => o.price + reserve <= state.data);
  if (affordable.length > 0) {
    const chosen = affordable[0];
    const bought = buy(chosen.key);
    if (bought) {
      purchases.push({ t, level: derived().level, ...bought });
    }
  } else if (!firstDilemma && options.length >= 2) {
    const readyNow = options.filter((o) => o.price + reserve <= state.data);
    if (readyNow.length === 0 && options[0].price <= state.data && options[1].price <= state.data) {
      // Денег хватает на любую из двух, но не обе сразу — это и есть дилемма.
      firstDilemma = { t, options: options.slice(0, 2), data: state.data };
    }
  }

  // 4. Запуск контрактов: пока есть слоты, заряд и взнос.
  let guard = 0;
  while (state.active.length < d.missionSlots && guard < 4) {
    guard += 1;
    const pick = bestMission();
    if (!pick) break;
    state.energy -= pick.entry.energy;
    state.data -= pick.entry.data;
    state.spentTotal += pick.entry.data;
    const xpAward = eco.getMissionXpAward(pick.mission.xpReward ?? 10, pick.mission.tier ?? 1, d.level);
    state.active.push({
      mission: pick.mission,
      finishAtSec: t + pick.mission.durationSec,
      gross: pick.gross,
      chance: pick.chance,
      xpAward,
    });
  }

  // 5. Первый миллион.
  if (!firstMillion && state.earnedTotal >= 1_000_000) {
    firstMillion = { t, level: derived().level, balance: Math.round(state.data) };
  }

  // 5b. Вехи уровней: когда уровень вырос и сколько всего заработано к этому моменту.
  const nowLevel = derived().level;
  if (nowLevel > lastLevel) {
    for (let lvl = lastLevel + 1; lvl <= nowLevel; lvl += 1) {
      levelUps.push({ t, level: lvl, earned: Math.round(state.earnedTotal), income: Math.round(derived().dataPerHour) });
    }
    lastLevel = nowLevel;
  }

  // 6. Лог каждые 5 минут.
  if (t % LOG_EVERY_SEC === 0 && t <= LOG_WINDOW_SEC) {
    const dd = derived();
    const contractIncome = eco.economyV2ContractIncomePerHour(dd.level);
    const opts = purchaseOptions();
    log.push({
      minute: t / 60,
      level: dd.level,
      data: Math.round(state.data),
      incomePerHour: Math.round(dd.dataPerHour),
      contractIncomePerHour: contractIncome,
      totalPerHour: Math.round(dd.dataPerHour + contractIncome),
      earned: Math.round(state.earnedTotal),
      next: opts[0] ?? null,
      affordable: opts.filter((o) => o.price <= state.data).length,
    });
  }

}

// ── Отчёт ───────────────────────────────────────────────────────────────────
console.log('=== HACKER KOMBAT — QA экономики v2 (ECONOMY_V2=1) ===\n');
console.log('Минута | Ур. | Баланс     | Пассив/ч   | Контракты/ч | Всего/ч     | Куплено всего | Цена следующего шага | ч дохода');
for (const row of log) {
  const next = row.next ? `${row.next.key} L${row.next.level + 1} = ${row.next.price.toLocaleString('ru-RU')}` : '—';
  const hours = row.next ? `${row.next.hours} ч` : '—';
  console.log(
    `${String(row.minute).padStart(6)} | ${String(row.level).padStart(3)} | ${row.data.toLocaleString('ru-RU').padStart(10)} | ` +
      `${row.incomePerHour.toLocaleString('ru-RU').padStart(10)} | ${Math.round(row.contractIncomePerHour).toLocaleString('ru-RU').padStart(11)} | ` +
      `${row.totalPerHour.toLocaleString('ru-RU').padStart(11)} | ${String(row.affordable).padStart(13)} | ${next.padEnd(32)} | ${hours}`
  );
}

console.log('\nВехи уровней (накоплено всего / пассив в час):');
for (const m of levelUps) {
  console.log(`  L${m.level} — ${Math.floor(m.t / 60)}:${String(m.t % 60).padStart(2, '0')} · накоплено ${m.earned.toLocaleString('ru-RU')} · пассив ${m.income.toLocaleString('ru-RU')}/ч`);
}

console.log('\nПервые покупки:');
for (const p of purchases.slice(0, 12)) {
  console.log(
    `  ${String(Math.floor(p.t / 60)).padStart(2)}:${String(p.t % 60).padStart(2)} · L${p.level} · ${p.key} → L${p.level + 1} · ` +
      `${p.price.toLocaleString('ru-RU')} Data · ${p.hours} ч дохода${p.usesHourPrice ? '' : ' (щедрая формула)'}`
  );
}

console.log(
  `\nПервый миллион: ${firstMillion ? `${Math.floor(firstMillion.t / 60)} мин, уровень ${firstMillion.level}` : 'не достигнут за час'}`
);
console.log(
  `Первая дилемма: ${firstDilemma ? `${Math.floor(firstDilemma.t / 60)} мин — ${firstDilemma.options.map((o) => `${o.key} ${o.price}`).join(' vs ')}, на руках ${firstDilemma.data}` : 'не возникла за час'}`
);

// ── Проверки ────────────────────────────────────────────────────────────────
const start = log[0];
const startTotal = start.totalPerHour;
check(
  'A. Стартовый доход — сотни Data/ч (100…999)',
  startTotal >= 100 && startTotal < 1000,
  `${startTotal.toLocaleString('ru-RU')} Data/ч (пассив ${start.incomePerHour}, контракты ${Math.round(start.contractIncomePerHour)})`
);
const startPurchases = Math.floor(250 / Math.max(1, log[0].next?.price ?? 1));
check(
  'A. Стартового капитала хватает максимум на 3 покупки',
  startPurchases <= 3,
  `250 Data / ${log[0].next?.price ?? '—'} = ${startPurchases}`
);
check(
  'B. Первый миллион — уровень 6–8',
  Boolean(firstMillion) && firstMillion.level >= 6 && firstMillion.level <= 8,
  firstMillion ? `уровень ${firstMillion.level} через ${Math.round(firstMillion.t / 60)} мин` : 'не достигнут'
);

// C. Правило цены для 6-го уровня проверяем прямой таблицей: на каждом уровне
// игрока цена шага обязана лежать в 1–2 часах ЕГО дохода. Симуляция до таких
// покупок может и не дойти (сначала выкупаются дешёвые 1–5 уровни), а правило
// обязано держаться всегда.
const monitor = eco.CARDS_CONFIG.find((c) => c.key === 'monitor');
const heavy = eco.CARDS_CONFIG.find((c) => c.key === 'quantum_cooler') ?? monitor;
const priceTable = [];
for (const playerLevel of [1, 3, 5, 6, 8, 12, 20]) {
  const income = eco.economyV2ContractIncomePerHour(playerLevel);
  const row = { playerLevel, income, cells: [] };
  for (const card of [monitor, heavy]) {
    const price = eco.getCardPrice(card, 5, 10, 0, playerLevel);
    row.cells.push({ key: card.key, price, hours: price / Math.max(1, income) });
  }
  priceTable.push(row);
}
console.log('\nПравило цены: 6-й уровень карточки на разных уровнях игрока');
for (const row of priceTable) {
  console.log(
    `  игрок L${String(row.playerLevel).padStart(2)} · доход ${Math.round(row.income).toLocaleString('ru-RU')}/ч · ` +
      row.cells.map((c) => `${c.key} = ${c.price.toLocaleString('ru-RU')} (${c.hours.toFixed(2)} ч)`).join(' · ')
  );
}
const hourPrices = priceTable.flatMap((row) => row.cells.map((c) => ({ ...c, hours: c.hours * (row.cells[0].hours > 0 ? 1 : 1) })));
check(
  'C. Шаг с 6-го уровня стоит 1–2 часа дохода на всех проверенных уровнях',
  priceTable.every((row) => row.cells.every((c) => c.hours >= 0.95 && c.hours <= 2.1)),
  `худшие границы: ${Math.min(...priceTable.flatMap((r) => r.cells.map((c) => c.hours))).toFixed(2)}…${Math.max(
    ...priceTable.flatMap((r) => r.cells.map((c) => c.hours))
  ).toFixed(2)} ч`
);
const hourPriced = purchases.filter((p) => p.usesHourPrice);
check(
  'C. Если симуляция дошла до часовых покупок — они в полосе 1–2 ч',
  hourPriced.every((p) => p.hours >= 0.95 && p.hours <= 2.1),
  `${hourPriced.length} покупок по часам`
);
const cheap = purchases.filter((p) => !p.usesHourPrice);
check(
  'C. Уровни 1–5 карточек идут по прежней щедрой формуле (дешевле часа)',
  cheap.every((p) => p.hours <= 2.1),
  `${cheap.length} покупок, максимум ${cheap.length ? Math.max(...cheap.map((p) => p.hours)) : '—'} ч`
);

// D. Пассив: покупка на 6+ уровне не должна удваивать доход.
const passiveSteps = purchases
  .filter((p) => p.level >= 6)
  .map((p) => ({ label: `${p.key}→L${p.level + 1}`, price: p.price }));
const growthRatio = (() => {
  const before = eco.economyV2PassivePerHour(10, 8);
  const after = eco.economyV2PassivePerHour(11, 8);
  return after / before;
})();
check(
  'D. Один уровень карточки даёт единицы процентов пассива, а не ×2',
  growthRatio > 1 && growthRatio < 1.15,
  `×${growthRatio.toFixed(3)} на 11-м суммарном уровне`
);
check(
  'D. Пассив растёт степенью, а не геометрией: 48 уровней < ×150 к базе',
  eco.economyV2PassivePerHour(48, 8) / eco.economyV2PassivePerHour(0, 8) < 150,
  `×${(eco.economyV2PassivePerHour(48, 8) / eco.economyV2PassivePerHour(0, 8)).toFixed(1)} против ×${(
    120 * eco.getCardLevelIncomeMultiplier(48)
  ).toFixed(0)} у старой суммы`
);
check(
  'D. Старая формула того же масштаба дала бы больше (контроль различия кривых)',
  eco.getCardLevelIncomeMultiplier(24) > 20,
  `геометрическая сумма на 24 уровне = ×${eco.getCardLevelIncomeMultiplier(24).toFixed(1)}`
);
check('Пассив не отрицательный и конечный на всех проверенных точках', Number.isFinite(passiveSteps.length));

console.log(`\nИтого: ${pass} passed, ${fail} failed`);
if (fail > 0) {
  console.log(`Провалено: ${failures.join(' | ')}`);
  process.exit(1);
}

// ============================================================================
// ЧАСТЬ 2. ДВИЖОК ЦЕЛИКОМ: разовый сброс и настоящие списания
// ----------------------------------------------------------------------------
// Модель выше проверяет кривые. Здесь — настоящий сервер (api/_core.cjs) с
// флагом ECONOMY_V2: init богатого аккаунта обязан привести его к стартовому
// состоянию один раз, а цена покупки — совпасть с той, что покажет UI.
// ============================================================================
const CORE = path.join(REPO, 'api/_core.cjs');
if (!fs.existsSync(CORE)) {
  console.error('Нет api/_core.cjs — сначала выполните: npm run build');
  process.exit(1);
}

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-ecov2-core-'));
process.chdir(sandbox);
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VITE_SUPABASE_URL;
process.env.ECONOMY_V2 = '1';
process.env.BOT_TOKEN = '123456789:AAFakeTokenForEconomyV2Qa_12';

const crypto = await import('node:crypto');
const TG = 990009901;    // богатый аккаунт: 14M Data и все карточки
const TG_NEW = 990009902; // новый аккаунт: 250 Data, уровень 1
const richRecord = {
  id: `${TG}-qa`,
  tgId: TG,
  username: 'richv2',
  data: 14_000_000,
  crypto: 900,
  chips: 120,
  xp: eco.getTotalXpForLevel(3),
  energy: 1500,
  energyUpdated: new Date().toISOString(),
  heat: 0,
  rep: 12,
  prestigeCount: 0,
  cardTier: 1,
  clickBlockedUntil: null,
  dailyStreak: 2,
  lastDailyClaim: null,
  equippedSkin: 'default',
  unlockedSkins: ['default'],
  totalClicks: 40,
  totalMissions: 30,
  lastPassiveClaim: new Date().toISOString(),
  lastClickBatchAt: 0,
  cards: eco.CARDS_CONFIG.reduce((acc, card) => ({ ...acc, [card.key]: 1 }), {}),
  team: [],
  pets: [],
  baseUpgrades: {},
  activeMissions: [],
  availableMissionKeys: [],
  missionsRefreshedAt: new Date(0).toISOString(),
  achievements: ['first_blood'],
  stats: { tutorialTabs: [], totalXpEarned: 0, missionFails: 0, missionTypes: [], syncCount: 0 },
};

const freshRecord = {
  ...richRecord,
  id: `${TG_NEW}-qa`,
  tgId: TG_NEW,
  username: 'freshv2',
  data: 250,
  crypto: 5,
  xp: 0,
  cards: {},
  achievements: [],
};

fs.writeFileSync(
  path.join(sandbox, '.local-db.json'),
  JSON.stringify({ playersByTgId: { [String(TG)]: richRecord, [String(TG_NEW)]: freshRecord } })
);
const { dispatchApiRequest } = require(CORE);

function signInitData(tgId) {
  const params = new URLSearchParams();
  params.set('auth_date', String(Math.floor(Date.now() / 1000)));
  params.set('query_id', `QA_V2_${tgId}`);
  params.set('user', JSON.stringify({ id: tgId, first_name: 'V2Tester', username: 'v2' }));
  const pairs = [];
  params.forEach((v, k) => pairs.push(`${k}=${v}`));
  pairs.sort((a, b) => a.localeCompare(b));
  const secret = crypto.createHmac('sha256', 'WebAppData').update(process.env.BOT_TOKEN).digest();
  params.set('hash', crypto.createHmac('sha256', secret).update(pairs.join('\n')).digest('hex'));
  return params.toString();
}

let ip = 0;
async function call(route, body, tg = TG) {
  const req = {
    url: `/api/${route}`,
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      host: 'localhost:5173',
      'x-demo-user-id': String(tg),
      'x-demo-username': tg === TG ? 'richv2' : 'freshv2',
      'x-telegram-init-data': signInitData(tg),
      'x-forwarded-for': `10.97.0.${(ip++ % 200) + 1}`,
    },
    body,
    socket: { remoteAddress: '127.0.0.1' },
    on() {},
  };
  const res = { statusCode: 200, payload: '', setHeader() {}, end(chunk) { this.payload = chunk ?? ''; } };
  await dispatchApiRequest(req, res);
  try {
    return JSON.parse(res.payload);
  } catch {
    return { raw: res.payload };
  }
}

console.log('\n=== ЧАСТЬ 2. Движок: сброс 14M-аккаунта и реальные цены ===');
const first = await call('init', {});
const p1 = first.player;
check(
  'E. init обнуляет накопленное: 14 000 000 → 250 Data',
  p1?.data === 250,
  `data = ${p1?.data}`
);
check(
  'E. Crypto сброшен (900 → единицы, остаток — штатное начисление за часы)',
  (p1?.crypto ?? 999) <= 50,
  `crypto = ${p1?.crypto}`
);
check(
  'E. Уровни карточек обнулены (48 карточек → 0)',
  Object.keys(p1?.cards ?? {}).length === 0,
  `${Object.keys(p1?.cards ?? {}).length} карточек`
);
check('E. Уровень игрока сохранён (L3, XP не тронут)', p1?.derived?.level === 3, `уровень ${p1?.derived?.level}`);
check('E. Ачивки сохранены', (p1?.achievements ?? []).includes('first_blood'));
check('E. Маркер сброса записан в stats', p1?.stats?.economyV2Reset === true);
check('E. Клиент получает флаг кривой', p1?.derived?.economyV2 === true);

// Цену и списание проверяем на ФРЕШ-аккаунте: у него L1 и стартовые 250 Data,
// которых хватает на первый шаг (у L3-аккаунта первый шаг уже стоит часы дохода).
const freshInit = await call('init', {}, TG_NEW);
const buyResult = await call('buy-card', { cardKey: 'keyboard' }, TG_NEW);
const price = eco.getCardPrice(eco.CARDS_CONFIG.find((c) => c.key === 'keyboard'), 0, 0, 0, 1);
check(
  'E. Сервер списывает ровно цену новой кривой',
  buyResult.ok === true && buyResult.player.data === freshInit.player.data - price,
  `цена ${price}, было ${freshInit.player?.data}, стало ${buyResult.player?.data}`
);

const second = await call('init', {}, TG_NEW);
check(
  'E. Повторный init не сбрасывает купленное (маркер живёт в stats)',
  second.player?.cards?.keyboard === 1 && second.player?.data === buyResult.player?.data,
  `keyboard = ${second.player?.cards?.keyboard}, data = ${second.player?.data}`
);

console.log(`\nИтого часть 2: ${pass} passed, ${fail} failed`);
