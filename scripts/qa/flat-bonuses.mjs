/**
 * HACKER KOMBAT — QA v3.0: «Тиры и прогрессия на flat-бонусах» (пакет F).
 * ----------------------------------------------------------------------------
 * Что проверяем и почему именно это:
 *
 *   1) ФОРМУЛА: тировый бонус = dataCost / 48 ч из CARD_TIERS, без подгонок;
 *      уровневые рубежи — +50 CPU каждые 5 уровней и +0.2 к тапу каждые 10;
 *   2) FLAT НЕ МНОЖИТ: та же колода карточек + бонус = ровно плюс константа.
 *      Престиж ×2 константу не удваивает, две выдачи не складываются в процент;
 *   3) ВЫДАЧА ИДЕМПОТЕНТНА: повторный синк не дублирует ни тиры, ни рубежи;
 *      тиры и уровни выдаются независимо; старый сейв без поля догоняется;
 *      мусор в jsonb не даёт бонусов; дубли в журнале не удваивают сумму;
 *   4) ЗАПАС ≠ СКОРОСТЬ: flat-CPU меняет maxEnergy, но НЕ energyRegenPerSec;
 *      потолок регена ×2 (MAX_TOTAL_ENERGY_REGEN_BONUS) не сдвигается;
 *   5) МАГАЗИН D НЕ «ПРЫГАЕТ»: цены бустеров остаются 10/15/20 чипов и не
 *      зависят от flat-слоя; окупаемость тира по Data остаётся ~48 ч;
 *   6) СБОРКА/UI: строка «Инфраструктура» в карточке тира, строка рубежей в
 *      профиле, превью апгрейда считает с тем же flat-слоем; новых миграций нет.
 *
 * Запуск (нужен собранный api/_core.cjs: npm run build):
 *   node scripts/qa/flat-bonuses.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const REPO = process.cwd();
const CORE = path.join(REPO, 'api/_core.cjs');
if (!fs.existsSync(CORE)) {
  console.error('Нет api/_core.cjs — сначала выполните: npm run build');
  process.exit(1);
}

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-flat-bonuses-'));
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

const FLAT = await loadShared('shared/flatBonuses.config.ts');
const CARDS = await loadShared('shared/cards.config.ts');
const MECHANICS = await loadShared('shared/mechanics.ts');
const HACK = await loadShared('shared/hack.config.ts');
const BOOSTERS = await loadShared('shared/boosters.config.ts');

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

async function api(route, body = {}, seed = 'flat-bonuses-qa') {
  const req = {
    url: `/api/${route}`,
    method: 'POST',
    headers: {
      host: 'localhost:5173',
      'x-demo-user-id': seed,
      'x-demo-username': 'FlatTester',
      'x-forwarded-for': '10.53.0.1',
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

function readDb() {
  return JSON.parse(fs.readFileSync('.local-db.json', 'utf8'));
}

function patchRow(seed, mutate) {
  const db = readDb();
  const tgId = guestTgId(seed);
  const row = db.playersByTgId[String(tgId)];
  if (!row) throw new Error(`В локальной БД нет гостя ${seed} (${tgId})`);
  mutate(row);
  fs.writeFileSync('.local-db.json', JSON.stringify(db));
  reloadRuntime();
  return row;
}

function savedRow(seed) {
  return readDb().playersByTgId[String(guestTgId(seed))];
}

const flatOf = (result) => result?.player?.stats?.flatBonuses;
const derivedOf = (result) => result?.player?.derived ?? {};

async function seedPlayer(seed) {
  const init = await api('init', {}, seed);
  if (!init.ok) throw new Error(`init ${seed}: ${init.error}`);
  return init;
}

console.log('=== HACKER KOMBAT — QA v3.0: flat-бонусы (пакет F) ===\n');

// ============================================================================
// 1. КОНФИГ: формула и границы
// ============================================================================
check(
  'конфиг: payback-часы = 48 (окупаемость по построению)',
  FLAT.FLAT_TIER_PAYBACK_HOURS === 48,
  String(FLAT.FLAT_TIER_PAYBACK_HOURS)
);
check(
  'конфиг: бандл есть у тиров II–IV, у Тира I его нет',
  FLAT.TIER_FLAT_BONUSES.length === 3 &&
    FLAT.TIER_FLAT_BONUSES.map((bonus) => bonus.tier).join(',') === '2,3,4' &&
    FLAT.getTierFlatBonus(1) === null,
  FLAT.TIER_FLAT_BONUSES.map((bonus) => bonus.tier).join(',')
);
for (const bonus of FLAT.TIER_FLAT_BONUSES) {
  const tierCfg = CARDS.CARD_TIERS.find((tier) => tier.tier === bonus.tier);
  const expected = Math.round(tierCfg.dataCost / FLAT.FLAT_TIER_PAYBACK_HOURS);
  check(
    `конфиг: Тир ${bonus.tier} = dataCost / 48 ч`,
    bonus.dataPerHour === expected,
    `+${bonus.dataPerHour} Data/ч (${tierCfg.dataCost} / 48 = ${expected})`
  );
  check(
    `конфиг: Тир ${bonus.tier} даёт запас CPU, а не скорость`,
    bonus.maxEnergy > 0 && typeof bonus.maxEnergy === 'number',
    `+${bonus.maxEnergy} CPU`
  );
}
check(
  'конфиг: запас CPU по тирам 200 / 500 / 1000',
  FLAT.TIER_FLAT_BONUSES.map((bonus) => bonus.maxEnergy).join(',') === '200,500,1000'
);

const milestones = FLAT.flatLevelMilestones();
check(
  'конфиг: рубежи уровней — каждые 5 до 60 включительно',
  milestones.length === 12 && milestones[0] === 5 && milestones[milestones.length - 1] === 60,
  milestones.join(',')
);
check('конфиг: шаг рубежа = 5 уровней, надбавка = +50 CPU', FLAT.FLAT_LEVEL_CPU_STEP === 5 && FLAT.FLAT_LEVEL_CPU_AMOUNT === 50);
check('конфиг: тап-рубеж = каждые 10 уровней по +0.2', FLAT.FLAT_LEVEL_TAP_STEP === 10 && FLAT.FLAT_LEVEL_TAP_AMOUNT === 0.2);

const fullTotals = FLAT.flatBonusTotals({ version: 1, tiers: [2, 3, 4], levels: milestones });
check(
  'конфиг: полный журнал = +2 500/31 250/250 000 Data/ч, +2 300 CPU и +1.2 к тапу',
  fullTotals.dataPerHour === 2_500 + 31_250 + 250_000 &&
    fullTotals.maxEnergy === 200 + 500 + 1_000 + 12 * 50 &&
    fullTotals.clickPower === 1.2,
  `data ${fullTotals.dataPerHour}, cpu ${fullTotals.maxEnergy}, tap ${fullTotals.clickPower}`
);

const flatConfigSource = fs.readFileSync(path.join(REPO, 'shared/flatBonuses.config.ts'), 'utf8');
check(
  'конфиг: ни одного процента и множителя (правило пакета F)',
  !/(pct|Pct|percent|multiplier|Multiplier)\s*[:=]/i.test(
    flatConfigSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  ) && !/\d\s*%/.test(flatConfigSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''))
);

// ============================================================================
// 2. FLAT НЕ МНОЖИТ
// ============================================================================
const BASE = {
  cards: { monitor: 12, keyboard: 12, gpu: 12, server_rack: 12 },
  team: [],
  rep: 0,
  heat: 0,
  data: 0,
  xp: HACK.getTotalXpForLevel(20),
  prestigeCount: 0,
  equippedSkin: 'default',
  cardTier: 3,
};
const noFlat = MECHANICS.computeDerivedStats({ ...BASE });
const withTierBonus = MECHANICS.computeDerivedStats({
  ...BASE,
  flatBonuses: { dataPerHour: 2_500, maxEnergy: 200, clickPower: 0 },
});
check(
  'flat не множит: доход растёт РОВНО на константу тира',
  withTierBonus.dataPerHour - noFlat.dataPerHour === 2_500,
  `${noFlat.dataPerHour} → ${withTierBonus.dataPerHour}`
);
check(
  'flat не множит: два бандла складываются линейно (2 500 → 5 000)',
  MECHANICS.computeDerivedStats({
    ...BASE,
    flatBonuses: { dataPerHour: 5_000, maxEnergy: 0, clickPower: 0 },
  }).dataPerHour - noFlat.dataPerHour === 5_000
);
const prestigeNoFlat = MECHANICS.computeDerivedStats({ ...BASE, prestigeCount: 1 });
const prestigeWithFlat = MECHANICS.computeDerivedStats({
  ...BASE,
  prestigeCount: 1,
  flatBonuses: { dataPerHour: 2_500, maxEnergy: 200, clickPower: 0 },
});
check(
  'flat не множит: престиж ×2 константу НЕ удваивает',
  prestigeWithFlat.dataPerHour - prestigeNoFlat.dataPerHour === 2_500,
  `${prestigeNoFlat.dataPerHour} → ${prestigeWithFlat.dataPerHour} (престиж ×${prestigeNoFlat.prestigeMultiplier})`
);
const tapWithFlat = MECHANICS.computeDerivedStats({
  ...BASE,
  flatBonuses: { dataPerHour: 0, maxEnergy: 0, clickPower: 1.2 },
}).clickPower;
check(
  'flat не множит: сила тапа растёт на абсолют (+1.2), а не на процент',
  Math.abs(tapWithFlat - noFlat.clickPower - 1.2) < 1e-9,
  `${noFlat.clickPower} → ${tapWithFlat}`
);
// Автокликер считается от тапа БЕЗ flat-надбавки: иначе flat-тап стал бы
// множителем дохода через ботов (ровно то, что пакет F запрещает).
const teamWithBots = ['botmaster'];
const botsNoFlat = MECHANICS.computeDerivedStats({ ...BASE, team: teamWithBots });
const botsWithTapFlat = MECHANICS.computeDerivedStats({
  ...BASE,
  team: teamWithBots,
  flatBonuses: { dataPerHour: 0, maxEnergy: 0, clickPower: 1.2 },
});
check(
  'flat-тап не протекает в доход автокликера (боты не множат надбавку)',
  botsNoFlat.autoClickPerSec > 0 && botsWithTapFlat.dataPerHour === botsNoFlat.dataPerHour,
  `клик ${botsNoFlat.clickPower} → ${botsWithTapFlat.clickPower}, доход ${botsNoFlat.dataPerHour} vs ${botsWithTapFlat.dataPerHour}`
);

check(
  'flat: запас CPU прибавляется к maxEnergy',
  withTierBonus.maxEnergy - noFlat.maxEnergy === 200,
  `${noFlat.maxEnergy} → ${withTierBonus.maxEnergy}`
);
check(
  'flat: потолок запаса 5000 не пробивается даже огромным бонусом',
  MECHANICS.computeDerivedStats({
    ...BASE,
    flatBonuses: { dataPerHour: 0, maxEnergy: 100_000, clickPower: 0 },
  }).maxEnergy === MECHANICS.MAX_ENERGY_CAP,
  String(MECHANICS.MAX_ENERGY_CAP)
);
check(
  'derived отдаёт компоненты flat-слоя отдельно (для UI и проверок)',
  withTierBonus.flatDataPerHour === 2_500 &&
    withTierBonus.flatMaxEnergy === 200 &&
    withTierBonus.flatClickPower === 0
);

// ============================================================================
// 3. ЗАПАС ≠ СКОРОСТЬ: flat CPU не трогает реген и не двигает потолок ×2
// ============================================================================
check(
  'реген: flat-CPU не меняет energyRegenPerSec',
  withTierBonus.energyRegenPerSec === noFlat.energyRegenPerSec,
  `${noFlat.energyRegenPerSec} vs ${withTierBonus.energyRegenPerSec}`
);
const hugeFlatCpu = MECHANICS.computeDerivedStats({
  ...BASE,
  flatBonuses: { dataPerHour: 0, maxEnergy: 5_000, clickPower: 0 },
});
check(
  'реген: даже максимальный flat-запас не ускоряет восстановление',
  hugeFlatCpu.energyRegenPerSec === noFlat.energyRegenPerSec
);
const drinkOnly = MECHANICS.computeDerivedStats({ ...BASE, regenBoostPct: 0.25 });
const drinkAndFlat = MECHANICS.computeDerivedStats({
  ...BASE,
  regenBoostPct: 0.25,
  flatBonuses: { dataPerHour: 0, maxEnergy: 1_000, clickPower: 0 },
});
check(
  'реген: энерго-напиток (+25%) считается одинаково с flat-CPU и без него',
  drinkOnly.energyRegenPerSec === drinkAndFlat.energyRegenPerSec
);
const absurdRegen = MECHANICS.computeDerivedStats({ ...BASE, regenBoostPct: 10 });
const maxAllowedRegen =
  (1 / MECHANICS.cpuRegenSecondsForLevel(HACK.getLevelProgress(HACK.getTotalXpForLevel(20)).level)) *
  (1 + MECHANICS.MAX_TOTAL_ENERGY_REGEN_BONUS);
check(
  'реген: потолок ×2 держится и flat-слой его не обходит',
  absurdRegen.energyRegenPerSec <= maxAllowedRegen + 1e-9,
  `${absurdRegen.energyRegenPerSec.toFixed(4)} ≤ ${maxAllowedRegen.toFixed(4)}`
);
check(
  'реген: MAX_TOTAL_ENERGY_REGEN_BONUS = 1 (итого ×2)', MECHANICS.MAX_TOTAL_ENERGY_REGEN_BONUS === 1
);

const mechanicsSource = fs.readFileSync(path.join(REPO, 'shared/mechanics.ts'), 'utf8');
const regenBlock = mechanicsSource.slice(
  mechanicsSource.indexOf('const totalRegenBonusPct'),
  mechanicsSource.indexOf('const baseHeatMult')
);
check(
  'исходник: flat-слой не участвует в расчёте скорости регена',
  regenBlock.length > 0 && !/flat/i.test(regenBlock),
  regenBlock.split('\n')[0].trim()
);
const engineSource = fs.readFileSync(path.join(REPO, 'api/_lib/gameEngine.ts'), 'utf8');
check(
  'исходник: в deriveStats flat-сумма уходит отдельным полем, а не в regenBoostPct',
  /flatBonuses: flatBonusTotals\(record\.stats\.flatBonuses\)/.test(engineSource) &&
    !/regenBoostPct:\s*[^,\n]*flatBonusTotals/.test(engineSource)
);

// ============================================================================
// 4. МАГАЗИН D: цены не зависят от flat-слоя, окупаемость тира не «прыгает»
// ============================================================================
check(
  'магазин D: цены бустеров прежние 10 → 15 → 20 чипов',
  BOOSTERS.BOOSTER_SLOT_PRICES.join(',') === '10,15,20' && BOOSTERS.BOOSTER_DAILY_LIMIT === 3
);
const boostersSource = fs.readFileSync(path.join(REPO, 'shared/boosters.config.ts'), 'utf8');
check(
  'магазин D: в конфиге бустеров нет ни дохода, ни flat-слоя',
  !/dataPerHour|flatBonus/i.test(boostersSource.split('export const BOOSTERS_CONFIG')[0])
);
const boosterPurchaseBlock = engineSource.slice(
  engineSource.indexOf('function handleBoosterPurchase'),
  engineSource.indexOf('function handleBoosterPurchase') + 6_000
);
check(
  'магазин D: покупка списывает чипы и не считает ничего от Data/часа',
  /record\.chips\s*-=/.test(boosterPurchaseBlock) && !/dataPerHour|flatBonus/i.test(boosterPurchaseBlock)
);

const pricing = await loadShared('shared/pricing.config.ts');
const anchor = pricing.expectedHourlyIncome(20);
check(
  'цены: опорный доход зависит только от уровня (flat его не двигает)',
  pricing.expectedHourlyIncome.length === 1 && anchor === pricing.expectedHourlyIncome(20),
  `${anchor} Data/ч на Ур. 20`
);
// Типичный игрок Тира III: 10 карточек по 35 уровней. Бонус Тира II уже выдан.
const tier3Cards = Object.fromEntries(
  ['monitor', 'keyboard', 'gpu', 'server_rack', 'scout_drone', 'quantum_cooler', 'vpn', 'antidetect', 'gamer_chair', 'coffee_machine'].map(
    (key) => [key, 35]
  )
);
const tier3Cfg = CARDS.CARD_TIERS.find((tier) => tier.tier === 3);
const tier3Income = MECHANICS.computeDerivedStats({
  ...BASE,
  cards: tier3Cards,
  cardTier: 3,
  xp: HACK.getTotalXpForLevel(35),
  flatBonuses: { dataPerHour: 2_500, maxEnergy: 200, clickPower: 0.6 },
}).dataPerHour;
const tier3Payback = tier3Cfg.dataCost / tier3Income;
const tier3PaybackNoFlat = tier3Cfg.dataCost / (tier3Income - 2_500);
check(
  'баланс D/F: бонус тира не «прыгает» — окупаемость тира меняется < 1 %',
  Math.abs(tier3Payback - tier3PaybackNoFlat) / tier3PaybackNoFlat <= 0.01,
  `${(tier3Payback * 60).toFixed(1)} мин vs ${(tier3PaybackNoFlat * 60).toFixed(1)} мин без бонуса`
);
// Та же мысль, но по построению конфига: бонус платит сам себя ровно за 48 ч
// при ДИЗАЙНЕРСКОМ доходе (dataCost / bonus), а не при доходе игрока.
const paybackHoursForBonus = tier3Cfg.dataCost / FLAT.getTierFlatBonus(3).dataPerHour;
check(
  'баланс D/F: по формуле тир окупается ровно за 48 ч, в каком бы темпе ни играли',
  paybackHoursForBonus === FLAT.FLAT_TIER_PAYBACK_HOURS,
  `${paybackHoursForBonus} ч`
);
check(
  'баланс D/F: бонус тира — константа, а не доля дохода (не зависит от дохода)',
  FLAT.getTierFlatBonus(3).dataPerHour ===
    Math.round(tier3Cfg.dataCost / FLAT.FLAT_TIER_PAYBACK_HOURS) &&
    FLAT.getTierFlatBonus(3).dataPerHour < tier3Income * 0.01,
  `+${FLAT.getTierFlatBonus(3).dataPerHour} против ${tier3Income.toLocaleString('ru-RU')} Data/ч`
);

// ============================================================================
// 5. ВЫДАЧА: идемпотентность, независимость, старый сейв, мусор
// ============================================================================
const fresh = await seedPlayer('flat-fresh');
check(
  'новый игрок: журнал создан и пуст',
  JSON.stringify(flatOf(fresh)) === JSON.stringify({ version: 1, tiers: [], levels: [] }),
  JSON.stringify(flatOf(fresh))
);
check(
  'новый игрок: flat-слой в derived нулевой',
  derivedOf(fresh).flatDataPerHour === 0 &&
    derivedOf(fresh).flatMaxEnergy === 0 &&
    derivedOf(fresh).flatClickPower === 0
);

// Тир II + 10 уровень.
const tierSeed = 'flat-tier2';
await seedPlayer(tierSeed);
patchRow(tierSeed, (row) => {
  row.cardTier = 2;
  row.xp = HACK.getTotalXpForLevel(10);
  delete row.stats.flatBonuses;
});
const tierInit = await api('init', {}, tierSeed);
check(
  'выдача: Тир II и 10-й уровень дают тир + рубежи 5/10',
  JSON.stringify(flatOf(tierInit).tiers) === JSON.stringify([2]) &&
    JSON.stringify(flatOf(tierInit).levels) === JSON.stringify([5, 10]),
  JSON.stringify(flatOf(tierInit))
);
check(
  'выдача: derived получил 2 500 Data/ч, 300 запаса CPU и 0.2 к тапу',
  derivedOf(tierInit).flatDataPerHour === 2_500 &&
    derivedOf(tierInit).flatMaxEnergy === 300 &&
    derivedOf(tierInit).flatClickPower === 0.2,
  JSON.stringify({
    data: derivedOf(tierInit).flatDataPerHour,
    cpu: derivedOf(tierInit).flatMaxEnergy,
    tap: derivedOf(tierInit).flatClickPower,
  })
);

const tierInitAgain = await api('init', {}, tierSeed);
check(
  'идемпотентность: повторный синк не дублирует тиры и рубежи',
  JSON.stringify(flatOf(tierInitAgain)) === JSON.stringify(flatOf(tierInit)) &&
    derivedOf(tierInitAgain).flatDataPerHour === derivedOf(tierInit).flatDataPerHour,
  JSON.stringify(flatOf(tierInitAgain))
);
check(
  'идемпотентность: в журнале нет повторов',
  new Set(flatOf(tierInitAgain).levels).size === flatOf(tierInitAgain).levels.length &&
    new Set(flatOf(tierInitAgain).tiers).size === flatOf(tierInitAgain).tiers.length
);

// Тир III — добавляет бандл, старый не пересчитывает.
patchRow(tierSeed, (row) => {
  row.cardTier = 3;
});
const tier3Init = await api('init', {}, tierSeed);
check(
  'тиры: Тир III дописывается к журналу без потери Тира II',
  JSON.stringify(flatOf(tier3Init).tiers) === JSON.stringify([2, 3]) &&
    derivedOf(tier3Init).flatDataPerHour === 33_750 &&
    derivedOf(tier3Init).flatMaxEnergy === 800,
  `${derivedOf(tier3Init).flatDataPerHour} Data/ч, ${derivedOf(tier3Init).flatMaxEnergy} CPU`
);

// Независимость слоёв: только уровни, тиры не тронуты.
const levelsOnlySeed = 'flat-levels-only';
await seedPlayer(levelsOnlySeed);
patchRow(levelsOnlySeed, (row) => {
  row.cardTier = 1;
  row.xp = HACK.getTotalXpForLevel(25);
  delete row.stats.flatBonuses;
});
const levelsOnly = await api('init', {}, levelsOnlySeed);
check(
  'независимость: уровни без тиров — журнал только с рубежами',
  flatOf(levelsOnly).tiers.length === 0 &&
    JSON.stringify(flatOf(levelsOnly).levels) === JSON.stringify([5, 10, 15, 20, 25]),
  JSON.stringify(flatOf(levelsOnly).levels)
);
check(
  'независимость: 5 рубежей = +250 запаса CPU и +0.4 к тапу, без Data',
  derivedOf(levelsOnly).flatMaxEnergy === 250 &&
    derivedOf(levelsOnly).flatClickPower === 0.4 &&
    derivedOf(levelsOnly).flatDataPerHour === 0,
  `${derivedOf(levelsOnly).flatMaxEnergy} CPU, ${derivedOf(levelsOnly).flatClickPower} тап`
);

// Старый сейв: поля нет вовсе — «догоняется» на первом синке.
const legacySeed = 'flat-legacy';
await seedPlayer(legacySeed);
patchRow(legacySeed, (row) => {
  row.cardTier = 4;
  row.xp = HACK.getTotalXpForLevel(60);
  delete row.stats.flatBonuses;
});
const legacyInit = await api('init', {}, legacySeed);
check(
  'старый сейв: без поля журнал создаётся по уже достигнутому прогрессу',
  JSON.stringify(flatOf(legacyInit).tiers) === JSON.stringify([2, 3, 4]) &&
    flatOf(legacyInit).levels.length === 12,
  JSON.stringify(flatOf(legacyInit).tiers)
);
check(
  'старый сейв: полный бандл = 283 750 Data/ч и +2 300 CPU',
  derivedOf(legacyInit).flatDataPerHour === 283_750 && derivedOf(legacyInit).flatMaxEnergy === 2_300,
  `${derivedOf(legacyInit).flatDataPerHour} / ${derivedOf(legacyInit).flatMaxEnergy}`
);
const legacyRow = savedRow(legacySeed);
check(
  'старый сейв: журнал сохранён в stats (белый список не теряет поле)',
  legacyRow.stats.flatBonuses &&
    legacyRow.stats.flatBonuses.version === 1 &&
    legacyRow.stats.flatBonuses.levels.length === 12
);

// Мусор и дубли в jsonb.
const junkSeed = 'flat-junk';
await seedPlayer(junkSeed);
patchRow(junkSeed, (row) => {
  row.cardTier = 2;
  row.xp = HACK.getTotalXpForLevel(10);
  row.stats.flatBonuses = {
    version: 99,
    tiers: [1, 9, 2, 2, 'x', -3],
    levels: [7, 999, 5, 5, null],
  };
});
const junkInit = await api('init', {}, junkSeed);
check(
  'мусор: неизвестные тиры и рубежи отбрасываются, дубли схлопываются',
  JSON.stringify(flatOf(junkInit).tiers) === JSON.stringify([2]) &&
    JSON.stringify(flatOf(junkInit).levels) === JSON.stringify([5, 10]) &&
    !flatOf(junkInit).levels.includes(7) &&
    !flatOf(junkInit).levels.includes(999),
  JSON.stringify(flatOf(junkInit))
);
check(
  'мусор: версия приводится к текущей',
  flatOf(junkInit).version === 1
);
check(
  'дубли: сумма журнала не удваивается',
  derivedOf(junkInit).flatDataPerHour === 2_500,
  String(derivedOf(junkInit).flatDataPerHour)
);

// Потолок запаса на сервере: без пробития 5000.
const capSeed = 'flat-cap';
await seedPlayer(capSeed);
patchRow(capSeed, (row) => {
  row.cardTier = 4;
  row.xp = HACK.getTotalXpForLevel(80);
});
const capInit = await api('init', {}, capSeed);
check(
  'потолок: maxEnergy с тирами и рубежами ≤ 5000',
  derivedOf(capInit).maxEnergy <= 5000,
  String(derivedOf(capInit).maxEnergy)
);
check(
  'потолок: выше 60-го уровня новых рубежей нет',
  flatOf(capInit).levels.length === 12 && flatOf(capInit).levels[11] === 60,
  flatOf(capInit).levels.join(',')
);
check(
  'потолок: тап-надбавка упирается в +1.2 и не растёт дальше',
  derivedOf(capInit).flatClickPower === 1.2,
  String(derivedOf(capInit).flatClickPower)
);

// ============================================================================
// 6. UI И СБОРКА
// ============================================================================
const upgradesSource = fs.readFileSync(path.join(REPO, 'src/pages/UpgradesPage.tsx'), 'utf8');
const profileSource = fs.readFileSync(path.join(REPO, 'src/pages/ProfilePage.tsx'), 'utf8');
check(
  'UI: строка «Инфраструктура» в карточке тира',
  upgradesSource.includes('data-qa="tier-flat-bonus"') &&
    upgradesSource.includes('describeTierFlatBonus') &&
    upgradesSource.includes('Инфраструктура')
);
check(
  'UI: карточка тира показывает бандл следующего тира',
  upgradesSource.includes('data-qa="tier-flat-bonus-next"') &&
    upgradesSource.includes('Включит:')
);
check(
  'UI: рубежи уровней — одной строкой в профиле',
  profileSource.includes('data-qa="profile-flat-levels"') &&
    profileSource.includes('nextFlatLevelMilestone') &&
    profileSource.includes('Рубежи уровней')
);
check(
  'UI: превью апгрейда считает с тем же flat-слоем (нет ложного минуса)',
  /flatBonuses:\s*\{[\s\S]{0,220}flatDataPerHour/.test(upgradesSource) &&
    upgradesSource.includes('flatClickPower'),
  'projectedDerived'
);
check(
  'UI: в новых строках нет hex-цветов (только токены темы)',
  !/#[0-9a-f]{3,8}/i.test(
    upgradesSource.slice(
      upgradesSource.indexOf('data-qa="tier-flat-bonus"') - 200,
      upgradesSource.indexOf('data-qa="tier-flat-bonus-next"') + 400
    ).replace(/\/\*[\s\S]*?\*\//g, '')
  )
);
check(
  'UI: в строках про бонусы нет процентов (только абсолюты)',
  !/процент|%/.test(
    profileSource.slice(
      profileSource.indexOf('data-qa="profile-flat-levels"') - 200,
      profileSource.indexOf('data-qa="profile-flat-levels"') + 900
    )
  )
);

const migrationsDir = path.join(REPO, 'supabase/migrations');
const migrationFiles = fs
  .readdirSync(migrationsDir)
  .filter((file) => file.endsWith('.sql'))
  .sort();
check(
  'миграций нет: последняя по-прежнему 024, файлов про flat-бонусы не появилось',
  migrationFiles[migrationFiles.length - 1].startsWith('024') &&
    !migrationFiles.some((file) => /flat|bonus/i.test(file)),
  migrationFiles[migrationFiles.length - 1]
);

const bundleAssets = path.join(REPO, 'dist/assets');
const profileChunk = fs.existsSync(bundleAssets)
  ? fs.readdirSync(bundleAssets).find((file) => /^ProfilePage-.*\.js$/.test(file))
  : null;
check('сборка: чанк профиля собран', Boolean(profileChunk), profileChunk ?? 'нет dist/assets');

// ── Итог ────────────────────────────────────────────────────────────────────
console.log('');
if (fail > 0) {
  console.log(`FAILED: ${fail} из ${pass + fail}`);
  console.log(`  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`OK: ${pass} проверок, 0 fail`);
