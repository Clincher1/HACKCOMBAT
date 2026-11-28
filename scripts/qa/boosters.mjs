/**
 * HACKER KOMBAT — QA v1.9: «Три бустера дня» (пакет D).
 * ----------------------------------------------------------------------------
 * Проверяем то, что нельзя увидеть глазами и легко сломать обратно:
 *
 *   1) КОНФИГ: три бустера, цены 10 → 15 → 20 (всего 45), лимит 3/сутки,
 *      эффекты только временные и НЕ доходные (ни Data, ни тапов, ни контрактов);
 *   2) ПОКУПКА: цена берётся по порядку покупки, чипы списываются ровно на неё;
 *   3) ОТКАЗ БЕЗ СПИСАНИЯ: нехватка чипов, повтор типа, четвёртая покупка —
 *      чипы, счётчик и эффекты не меняются;
 *   4) ЭФФЕКТЫ: реген +40% (и потолок ×2 вместе с напитком и Базой), Heat −60
 *      со щитом на 10 минут (поглощение перегрева), «Второй ролл» — гарантированный
 *      лишний предмет за следующий успешный взлом, ровно один раз;
 *   5) СМЕНА ДНЯ: вчерашние покупки не блокируют сегодняшние;
 *   6) UI: секция «Магазин дня» на экране «Задания» под целями, data-qa,
 *      тап-таргеты ≥ 44 px, без hex, без новой плитки на столе и без вкладок.
 *
 * Запуск (нужен собранный api/_core.cjs: npm run build):
 *   node scripts/qa/boosters.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const REPO = process.cwd();
const CORE = path.join(REPO, 'api/_core.cjs');
if (!fs.existsSync(CORE)) {
  console.error('Нет api/_core.cjs — сначала выполните: npm run build');
  process.exit(1);
}

let pass = 0;
let fail = 0;
const failures = [];
function check(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log(`PASS — ${name}${extra !== '' ? ` :: ${extra}` : ''}`);
  } else {
    fail += 1;
    failures.push(name);
    console.log(`FAIL — ${name}${extra !== '' ? ` :: ${extra}` : ''}`);
  }
}

const esbuild = require('esbuild');
function loadShared(entry) {
  const outfile = path.join(os.tmpdir(), `hk-bst-${path.basename(entry)}-${process.pid}.cjs`);
  esbuild.buildSync({
    entryPoints: [path.join(REPO, entry)],
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    logLevel: 'silent',
  });
  return require(outfile);
}

const boosters = loadShared('shared/boosters.config.ts');
const mechanics = loadShared('shared/mechanics.ts');
const consumables = loadShared('shared/consumables.config.ts');

console.log('=== HACKER KOMBAT — QA v1.9: бустеры дня ===\n');

// ============================================================================
// 1. КОНФИГ
// ============================================================================
const catalog = boosters.BOOSTERS_CONFIG;
check('каталог: ровно три бустера', catalog.length === 3, `${catalog.length} шт.`);
check(
  'каталог: ключи уникальны и совпадают с ожидаемыми',
  new Set(catalog.map((b) => b.key)).size === 3 &&
    ['turbo_core', 'cryo_run', 'second_roll'].every((key) => Boolean(boosters.getBoosterDefinition(key)))
);
check(
  'цены: 10 → 15 → 20, всего 45 за день',
  JSON.stringify([...boosters.BOOSTER_SLOT_PRICES]) === JSON.stringify([10, 15, 20]) &&
    boosters.boosterDayTotalPrice() === 45 &&
    boosters.boosterPriceForPurchase(0) === 10 &&
    boosters.boosterPriceForPurchase(1) === 15 &&
    boosters.boosterPriceForPurchase(2) === 20 &&
    boosters.boosterPriceForPurchase(3) === null
);
check('лимит: 3 покупки в сутки', boosters.BOOSTER_DAILY_LIMIT === 3);
check(
  'эффекты: реген +40%/20 мин, Heat −60/щит 10 мин, второй ролл на 1 взлом',
  (() => {
    const turbo = boosters.getBoosterDefinition('turbo_core');
    const cryo = boosters.getBoosterDefinition('cryo_run');
    const roll = boosters.getBoosterDefinition('second_roll');
    return (
      turbo?.effect.kind === 'regen' &&
      turbo.effect.pctBoost === 0.4 &&
      turbo.effect.durationSec === 1200 &&
      cryo?.effect.kind === 'heat' &&
      cryo.effect.relief === 60 &&
      cryo.effect.shieldSec === 600 &&
      roll?.effect.kind === 'second_roll' &&
      roll.effect.rolls === 1
    );
  })()
);
check(
  'не-доходность: в конфиге нет множителей Data/тапов/контрактов',
  !/kind:\s*'(data|tap|channel|contract)'/.test(
    fs.readFileSync(path.join(REPO, 'shared/boosters.config.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  ) && catalog.every((b) => ['regen', 'heat', 'second_roll'].includes(b.effect.kind))
);
check(
  'каталог: у каждого есть имя, описание, иконка и токен цвета (без hex)',
  catalog.every(
    (b) =>
      b.name.length > 2 &&
      b.description.length > 20 &&
      b.icon.length > 0 &&
      b.accent.startsWith('var(--ui-') &&
      !/#[0-9a-f]{3,8}/i.test(b.accent)
  )
);

// Потолок ×2 — чистая функция механики (тот же, что в пакете C).
const baseStats = {
  cards: {},
  team: [],
  rep: 0,
  heat: 0,
  data: 0,
  prestigeCount: 0,
  equippedSkin: 'default',
};
const plainRegen = mechanics.computeDerivedStats({ ...baseStats }).energyRegenPerSec;
const turboRegen = mechanics.computeDerivedStats({ ...baseStats, regenBoostPct: 0.4 }).energyRegenPerSec;
const drinkAndTurbo = mechanics.computeDerivedStats({ ...baseStats, regenBoostPct: 0.65 }).energyRegenPerSec;
const overflowRegen = mechanics.computeDerivedStats({ ...baseStats, regenBoostPct: 5 }).energyRegenPerSec;
check(
  'реген: +40% даёт ровно ×1.4 к скорости',
  Math.abs(turboRegen - plainRegen * 1.4) < 1e-9,
  `${plainRegen.toFixed(3)} → ${turboRegen.toFixed(3)} CPU/с`
);
check(
  'реген: напиток +25% и турбо +40% складываются аддитивно (×1.65)',
  Math.abs(drinkAndTurbo - plainRegen * 1.65) < 1e-9
);
check(
  'реген: суммарный бонус упирается в потолок ×2',
  Math.abs(overflowRegen - plainRegen * 2) < 1e-9 && mechanics.MAX_TOTAL_ENERGY_REGEN_BONUS === 1,
  `${overflowRegen.toFixed(3)} CPU/с`
);

// ============================================================================
// 2. ЖИВОЙ ДВИЖОК: memory-fallback, без сети
// ============================================================================
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-boosters-'));
process.chdir(sandbox);
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
process.env.BOT_TOKEN = '123456789:AAFakeTokenForBoostersQa_1234567';

const NOW = Date.now();
const nowIso = new Date(NOW).toISOString();
const YESTERDAY = mechanics.getGameDayKey(NOW - 86_400_000);

function makeRecord(tgId, options = {}) {
  return {
    id: `${tgId}-qa`,
    tgId,
    username: `bst${tgId}`,
    data: options.data ?? 100000,
    crypto: options.crypto ?? 10,
    chips: options.chips ?? 100,
    xp: options.xp ?? 0,
    energy: options.energy ?? 1000,
    energyUpdated: nowIso,
    heat: options.heat ?? 0,
    rep: 0,
    prestigeCount: 0,
    cardTier: 1,
    clickBlockedUntil: null,
    dailyStreak: 0,
    lastDailyClaim: null,
    equippedSkin: 'default',
    unlockedSkins: ['default'],
    totalClicks: 0,
    totalMissions: options.totalMissions ?? 0,
    lastPassiveClaim: nowIso,
    lastClickBatchAt: 0,
    cards: {},
    team: [],
    pets: [],
    baseUpgrades: {},
    stats: {
      tutorialTabs: [],
      tutorialOpens: 0,
      tabsVisited: [],
      petFeedings: 0,
      petHungrySeen: 0,
      missionFails: 0,
      missionTypes: [],
      greyMissions: 0,
      nightSessions: 0,
      earlySessions: 0,
      idleSessions: 0,
      maxSessionMinutes: 0,
      bestHeatEscape: 0,
      heatPenalties: 0,
      shopFreezeMinutes: 0,
      petFeedingStreakDays: 0,
      lastPetFeedDay: null,
      trackEventsToday: 0,
      trackEventsDay: null,
      hackSuccessByType: {},
      hackFailByType: {},
      hacksByTier: {},
      totalXpEarned: 0,
      lastTapClaimAt: null,
      activeDayKey: null,
      activeSecondsToday: 0,
      chipsDayKey: null,
      chipsToday: 0,
      chipsCapNotifiedDay: null,
      lastQualifiedDayKey: null,
      lastActiveAt: null,
      offlineGraceUsed: false,
      ...(options.stats ?? {}),
    },
    items: options.items ?? {},
    activeMissions: [],
    availableMissionKeys: [],
    missionsRefreshedAt: nowIso,
    achievements: [],
  };
}

const TG = {
  turbo: 961000101,
  cryo: 961000102,
  combo: 961000103,
  limit: 961000104,
  poor: 961000105,
  repeat: 961000106,
  dayReset: 961000107,
  secondRoll: 961000108,
  noRoll: 961000109,
  shield: 961000110,
  heatControl: 961000111,
  energy: 961000112,
};

const playersByTgId = {};
const seed = (tgId, record) => {
  playersByTgId[String(tgId)] = record;
};

seed(TG.turbo, makeRecord(TG.turbo, { energy: 0, chips: 100 }));
seed(TG.cryo, makeRecord(TG.cryo, { heat: 90, chips: 100 }));
seed(TG.combo, makeRecord(TG.combo, { chips: 200 }));
seed(TG.limit, makeRecord(TG.limit, { chips: 200 }));
seed(TG.poor, makeRecord(TG.poor, { chips: 5 }));
seed(TG.repeat, makeRecord(TG.repeat, { chips: 100 }));
seed(
  TG.dayReset,
  makeRecord(TG.dayReset, {
    chips: 100,
    stats: {
      boostersToday: {
        dayKey: YESTERDAY,
        purchases: 3,
        byKey: {
          turbo_core: new Date(NOW - 90_000_000).toISOString(),
          cryo_run: new Date(NOW - 90_000_000).toISOString(),
          second_roll: new Date(NOW - 90_000_000).toISOString(),
        },
      },
    },
  })
);
seed(TG.secondRoll, makeRecord(TG.secondRoll, { chips: 100, energy: 1400 }));
seed(TG.noRoll, makeRecord(TG.noRoll, { chips: 100, energy: 1400 }));
// Щит: Heat ниже порога, чтобы на init не прилетел штраф; сам щит ставим покупкой.
/**
 * Heat-тесты. `totalMissions > 0` обязателен: у совсем нового игрока работает
 * newbie-protection (totalCardLevels === 0 && totalMissions === 0), и перегрев
 * не штрафует вообще — на таком сейве проверять щит бессмысленно.
 * Heat 95 < 100, чтобы на init не прилетел штраф до самого теста.
 */
seed(
  TG.shield,
  makeRecord(TG.shield, {
    heat: 95,
    chips: 100,
    energy: 1400,
    // totalMissions важен: при 0 и нулевых карточках включается newbie-protection
    // и перегрев вообще не штрафует — щит тогда нечем проверить.
    totalMissions: 12,
    stats: { heatShieldUntil: new Date(NOW + 300_000).toISOString() },
  })
);
seed(TG.heatControl, makeRecord(TG.heatControl, { heat: 95, energy: 1400, totalMissions: 12 }));
seed(
  TG.energy,
  makeRecord(TG.energy, {
    energy: 0,
    chips: 100,
    items: {
      [consumables.ENERGY_DRINK_ITEM_KEY]: {
        key: consumables.ENERGY_DRINK_ITEM_KEY,
        qty: 1,
        firstAcquiredAt: nowIso,
        updatedAt: nowIso,
      },
    },
  })
);

// Файл обязан лежать ДО require(core): движок кэширует БД в памяти модуля.
fs.writeFileSync(path.join(sandbox, '.local-db.json'), JSON.stringify({ playersByTgId }));

const realRandom = Math.random;
async function withRandom(values, fn) {
  let i = 0;
  Math.random = () => (i < values.length ? values[i++] : 0.99);
  try {
    return await fn();
  } finally {
    Math.random = realRandom;
  }
}

const { dispatchApiRequest } = require(CORE);

let ipCounter = 0;
function signInitData(tgId) {
  const params = new URLSearchParams();
  params.set('auth_date', String(Math.floor(Date.now() / 1000)));
  params.set('query_id', `QA_${tgId}_${Date.now()}`);
  params.set('user', JSON.stringify({ id: tgId, first_name: 'BstTester', username: `bst${tgId}` }));
  const pairs = [];
  params.forEach((v, k) => pairs.push(`${k}=${v}`));
  pairs.sort((a, b) => a.localeCompare(b));
  const secret = crypto.createHmac('sha256', 'WebAppData').update(process.env.BOT_TOKEN).digest();
  params.set('hash', crypto.createHmac('sha256', secret).update(pairs.join('\n')).digest('hex'));
  return params.toString();
}

async function call(tgId, route, body = undefined) {
  const req = {
    url: `/api/${route}`,
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      host: 'localhost:5173',
      'x-demo-user-id': String(tgId),
      'x-demo-username': `bst${tgId}`,
      'x-telegram-init-data': signInitData(tgId),
      'x-forwarded-for': `10.98.0.${(ipCounter++ % 200) + 1}`,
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
  await dispatchApiRequest(req, res);
  try {
    return { ...JSON.parse(res.payload), _status: res.statusCode };
  } catch {
    return { raw: res.payload, _status: res.statusCode };
  }
}

const buy = (tgId, boosterKey) => call(tgId, 'boosters', { action: 'buy', boosterKey });
const journal = () => {
  const db = JSON.parse(fs.readFileSync(path.join(sandbox, '.local-db.json'), 'utf8'));
  return db.itemDrops ?? [];
};
const itemsTotal = (res) => (res.player?.items ?? []).reduce((sum, stack) => sum + stack.qty, 0);

(async () => {
  // ── 3.1. «Турбо-ядро»: цена 10, реген ×1.4 ─────────────────────────────
  const turboInit = await call(TG.turbo, 'init');
  const baseRegen = turboInit.player.derived.energyRegenPerSec;
  const turboBuy = await buy(TG.turbo, 'turbo_core');
  check('турбо: покупка прошла', turboBuy.ok === true, turboBuy.error ?? '');
  check(
    'турбо: списано ровно 10 чипов (цена первого слота)',
    turboBuy.player.chips === turboInit.player.chips - 10,
    `${turboInit.player.chips} → ${turboBuy.player.chips}`
  );
  check(
    'турбо: скорость регена выросла в 1.4 раза',
    Math.abs(turboBuy.player.derived.energyRegenPerSec - baseRegen * 1.4) < 1e-9,
    `${baseRegen.toFixed(4)} → ${turboBuy.player.derived.energyRegenPerSec.toFixed(4)}`
  );
  check(
    'турбо: таймер ~20 минут',
    Math.abs(Date.parse(turboBuy.player.stats.turboRegenUntil ?? '') - Date.now() - 1_200_000) < 20_000
  );
  check('турбо: счётчик покупок 1 из 3', turboBuy.player.stats.boostersToday?.purchases === 1);
  check(
    'турбо: уведомление о покупке и цене через GameAlert',
    (turboBuy.alerts ?? []).some((a) => /Куплено: Турбо-ядро за 10/.test(String(a.title)))
  );
  check(
    'не-доходность: покупка не начисляет Data и чипы',
    turboBuy.player.data <= turboInit.player.data + 1 && turboBuy.player.chips === 90
  );

  // ── 3.2. «Крио-прогон»: −60 Heat и щит на 10 минут ─────────────────────
  const cryoBuy = await buy(TG.cryo, 'cryo_run');
  check('крио: покупка прошла', cryoBuy.ok === true, cryoBuy.error ?? '');
  check('крио: Heat 90 → 30', cryoBuy.player.heat === 30, `heat ${cryoBuy.player.heat}`);
  check(
    'крио: щит ~10 минут',
    Math.abs(Date.parse(cryoBuy.player.stats.heatShieldUntil ?? '') - Date.now() - 600_000) < 20_000
  );
  // Крио у этого игрока — первая покупка дня, значит цена первого слота (10).
  check(
    'крио: списано 10 чипов (первый слот) и счётчик 1',
    cryoBuy.player.chips === 90 && cryoBuy.player.stats.boostersToday?.purchases === 1,
    `${cryoBuy.player.chips}`
  );

  // ── 3.3. Все три за день = 45 чипов ─────────────────────────────────────
  const comboStart = await call(TG.combo, 'init');
  const chipsStart = comboStart.player.chips;
  const step1 = await buy(TG.combo, 'turbo_core');
  const step2 = await buy(TG.combo, 'cryo_run');
  const step3 = await buy(TG.combo, 'second_roll');
  check(
    'комбо: три покупки стоят 10 + 15 + 20 = 45',
    step1.player.chips === chipsStart - 10 &&
      step2.player.chips === chipsStart - 25 &&
      step3.player.chips === chipsStart - 45,
    `${chipsStart} → ${step3.player.chips}`
  );
  check('комбо: счётчик 3 из 3', step3.player.stats.boostersToday?.purchases === 3);

  const fourth = await buy(TG.combo, 'second_roll');
  const afterFourth = await call(TG.combo, 'init');
  check(
    'лимит: четвёртая покупка отклонена',
    fourth.ok !== true && /Лимит на сегодня/.test(String(fourth.error ?? '')),
    String(fourth.error ?? '')
  );
  check(
    'лимит: после отказа чипы не списаны',
    afterFourth.player.chips === chipsStart - 45,
    `${afterFourth.player.chips}`
  );

  // ── 3.4. Повтор типа в тот же день ──────────────────────────────────────
  const repeatInit = await call(TG.repeat, 'init');
  const repeatFirst = await buy(TG.repeat, 'turbo_core');
  const repeatSecond = await buy(TG.repeat, 'turbo_core');
  const repeatAfter = await call(TG.repeat, 'init');
  check(
    'повтор: второй раз тот же тип за сутки отклонён',
    repeatSecond.ok !== true && /уже куплен сегодня/.test(String(repeatSecond.error ?? '')),
    String(repeatSecond.error ?? '')
  );
  check(
    'повтор: чипы и счётчик не изменились',
    repeatAfter.player.chips === repeatInit.player.chips - 10 &&
      repeatAfter.player.stats.boostersToday?.purchases === 1,
    `${repeatFirst.player.chips} → ${repeatAfter.player.chips}`
  );

  // ── 3.5. Нехватка чипов: отказ без списания и без эффекта ───────────────
  const poorInit = await call(TG.poor, 'init');
  const poorBuy = await buy(TG.poor, 'turbo_core');
  const poorAfter = await call(TG.poor, 'init');
  check(
    'нехватка: покупка отклонена с понятным текстом',
    poorBuy.ok !== true && /Не хватает чипов/.test(String(poorBuy.error ?? '')),
    String(poorBuy.error ?? '')
  );
  check(
    'нехватка: чипы не списаны, эффекта нет, счётчик 0',
    poorAfter.player.chips === poorInit.player.chips &&
      poorAfter.player.stats.boostersToday?.purchases === 0 &&
      !poorAfter.player.stats.turboRegenUntil
  );

  // ── 3.6. Смена дня снимает лимиты ───────────────────────────────────────
  const dayResetBuy = await buy(TG.dayReset, 'turbo_core');
  check(
    'смена дня: вчерашние три покупки не блокируют сегодняшнюю и не дают скидку',
    dayResetBuy.ok === true &&
      dayResetBuy.player.stats.boostersToday?.purchases === 1 &&
      dayResetBuy.player.chips === 90,
    dayResetBuy.error ?? ''
  );

  // ── 3.7. «Второй ролл»: гарантированный лишний предмет ──────────────────
  const rollBuy = await buy(TG.secondRoll, 'second_roll');
  check(
    'второй ролл: куплен и ждёт взлома',
    rollBuy.ok === true && rollBuy.player.stats.secondRollReady === true,
    rollBuy.error ?? ''
  );
  const rollSession = await call(TG.secondRoll, 'hacks', { action: 'start', difficulty: 'hard' });
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const rollJournalBefore = journal().length;
  // Роллы: дроп (0.0), редкость (0.99 → common), индекс (0.99),
  // затем гарантированный второй предмет: редкость (0.0 → epic), индекс (0.0).
  const rollFinish = await withRandom([0.0, 0.99, 0.99, 0.0, 0.0], () =>
    call(TG.secondRoll, 'hacks', {
      action: 'finish',
      sessionId: rollSession.player.stats.hackSession.id,
      safeHits: 1,
      trapHits: 0,
    })
  );
  const rollRows = journal().slice(rollJournalBefore);
  check('второй ролл: взлом принят', rollFinish.ok === true, rollFinish.error ?? '');
  check('второй ролл: выдано два предмета', rollRows.length === 2, rollRows.map((r) => r.key).join(','));
  check(
    'второй ролл: второй предмет помечен outcome=second_roll',
    rollRows[1]?.outcome === 'second_roll'
  );
  check(
    'второй ролл: уведомление «Второй ролл» в алертах',
    (rollFinish.alerts ?? []).some((a) => /Второй ролл/.test(String(a.title)))
  );
  check('второй ролл: флаг погашен после использования', rollFinish.player.stats.secondRollReady !== true);

  // Второй взлом без бустера — только обычный ролл.
  const plainSession = await call(TG.noRoll, 'hacks', { action: 'start', difficulty: 'hard' });
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const plainBefore = journal().length;
  const plainFinish = await withRandom([0.0, 0.99, 0.99], () =>
    call(TG.noRoll, 'hacks', {
      action: 'finish',
      sessionId: plainSession.player.stats.hackSession.id,
      safeHits: 1,
      trapHits: 0,
    })
  );
  check(
    'второй ролл: без бустера лишнего предмета нет',
    plainFinish.ok === true && journal().length === plainBefore + 1,
    `${journal().length - plainBefore}`
  );

  // ── 3.8. Щит Heat: поглощение перегрева вместо штрафа ───────────────────
  // Важно: штраф/щит применяются в syncTimeAndRules, то есть на следующем
  // запросе после взлома. Поэтому Heat набираем в finish, а эффект читаем с init.
  const shieldInit = await call(TG.shield, 'init');
  const shieldDataBefore = shieldInit.player.data;
  const shieldSession = await call(TG.shield, 'hacks', { action: 'start', difficulty: 'hard' });
  await new Promise((resolve) => setTimeout(resolve, 1100));
  // 2 ловушки у hard: 2 × 12 × модификатор места ≈ +10 Heat → 95 → >100.
  // Одной ловушки мало: модификатор места срезает прибавку до ~5 (ровно порог).
  const shieldFinish = await withRandom([0.0, 0.99], () =>
    call(TG.shield, 'hacks', {
      action: 'finish',
      sessionId: shieldSession.player.stats.hackSession.id,
      safeHits: 0,
      trapHits: 2,
    })
  );
  // finish уже прогоняет syncTimeAndRules, поэтому щит срабатывает в том же ответе.
  check(
    'щит: перегрев поглощён — Heat → 50 без штрафа',
    shieldFinish.ok === true &&
      shieldFinish.player.heat === 50 &&
      shieldFinish.player.stats.heatPenalties === 0,
    `heat ${shieldFinish.player.heat}, штрафов ${shieldFinish.player.stats.heatPenalties}`
  );
  check(
    'щит: Data не потеряны и тапы не заблокированы',
    shieldFinish.player.data >= shieldDataBefore && !shieldFinish.player.clickBlockedUntil,
    `${Math.round(shieldDataBefore)} → ${Math.round(shieldFinish.player.data)}`
  );
  // Алерт мог уйти как в ответе finish, так и на следующем init — проверяем оба.
  const shieldAfter = await call(TG.shield, 'init');
  const shieldAlerts = [...(shieldFinish.alerts ?? []), ...(shieldAfter.alerts ?? [])];
  check(
    'щит: уведомление «патруль не заметил» через GameAlert',
    shieldAlerts.some((a) => /Крио-прогон: патруль не заметил/.test(String(a.title))),
    JSON.stringify(shieldAlerts.map((a) => a.title))
  );

  // Контроль: тот же перегрев без щита обязан штрафовать.
  const heatInit = await call(TG.heatControl, 'init');
  const heatDataBefore = heatInit.player.data;
  const heatSession = await call(TG.heatControl, 'hacks', { action: 'start', difficulty: 'hard' });
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const heatFinish = await withRandom([0.0, 0.99], () =>
    call(TG.heatControl, 'hacks', {
      action: 'finish',
      sessionId: heatSession.player.stats.hackSession.id,
      safeHits: 0,
      trapHits: 2,
    })
  );
  const heatAfter = await call(TG.heatControl, 'init');
  check(
    'без щита: перегрев по-прежнему штрафует (контроль)',
    heatFinish.ok === true && heatAfter.player.stats.heatPenalties === 1,
    `heat ${heatFinish.player.heat}, heatPenalties ${heatAfter.player.stats.heatPenalties}`
  );
  check(
    'без щита: Data потеряны на 10%',
    Math.abs(heatAfter.player.data - (heatDataBefore - Math.floor(heatDataBefore * 0.1))) < 2,
    `${Math.round(heatDataBefore)} → ${Math.round(heatAfter.player.data)}`
  );
  check('без щита: блокировка тапов выставлена', Boolean(heatAfter.player.clickBlockedUntil));

  // ── 3.9. Реген: турбо + напиток складываются, но не выше ×2 ─────────────
  const energyInit = await call(TG.energy, 'init');
  const energyBase = energyInit.player.derived.energyRegenPerSec;
  const drinkUse = await call(TG.energy, 'inventory', {
    action: 'use',
    itemKey: consumables.ENERGY_DRINK_ITEM_KEY,
  });
  check(
    'реген: напиток даёт +25%',
    Math.abs(drinkUse.player.derived.energyRegenPerSec - energyBase * 1.25) < 1e-9
  );
  const turboOnTop = await buy(TG.energy, 'turbo_core');
  check(
    'реген: турбо поверх напитка даёт ×1.65 (аддитивно, не множитель)',
    Math.abs(turboOnTop.player.derived.energyRegenPerSec - energyBase * 1.65) < 1e-9,
    `${energyBase.toFixed(4)} → ${turboOnTop.player.derived.energyRegenPerSec.toFixed(4)}`
  );
  check(
    'реген: потолок ×2 не превышен',
    turboOnTop.player.derived.energyRegenPerSec <= energyBase * 2 + 1e-9
  );

  // ============================================================================
  // 4. UI, РОУТ, ОТСУТСТВИЕ МИГРАЦИЙ
  // ============================================================================
  const section = fs.readFileSync(path.join(REPO, 'src/components/BoosterShopSection.tsx'), 'utf8');
  const sectionMarkup = section.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const tasksPage = fs.readFileSync(path.join(REPO, 'src/pages/TasksPage.tsx'), 'utf8');
  const deskLinks = fs.readFileSync(path.join(REPO, 'src/components/DeskQuickLinks.tsx'), 'utf8');
  const router = fs.readFileSync(path.join(REPO, 'api/_router.ts'), 'utf8');
  const routeFile = fs.readFileSync(path.join(REPO, 'api/_routes/boosters.ts'), 'utf8');
  const apiLib = fs.readFileSync(path.join(REPO, 'src/lib/api.ts'), 'utf8');

  check(
    'UI: секция подключена на «Задания» сразу под целями дня',
    tasksPage.includes('<BoosterShopSection />') &&
      tasksPage.indexOf('<DailyGoalsSection') < tasksPage.indexOf('<BoosterShopSection />')
  );
  check(
    'UI: data-qa по конвенции (секция, карточка, кнопка)',
    sectionMarkup.includes('data-qa="booster-shop"') &&
      sectionMarkup.includes('data-qa={`booster-card-${booster.key}`}') &&
      sectionMarkup.includes('data-qa={`booster-buy-${booster.key}`}')
  );
  check(
    'UI: кнопка гаснет при «куплено», лимите и нехватке чипов',
    /disabled=\{disabled\}/.test(sectionMarkup) &&
      sectionMarkup.includes('bought') &&
      sectionMarkup.includes('limitReached') &&
      sectionMarkup.includes('affordable')
  );
  check(
    'UI: цена и лимит берутся из конфига, а не пишутся руками',
    sectionMarkup.includes('boosterPriceForPurchase') &&
      sectionMarkup.includes('BOOSTER_DAILY_LIMIT') &&
      sectionMarkup.includes('boosterDayTotalPrice')
  );
  check(
    'UI: таймеры эффектов читают серверные поля stats',
    sectionMarkup.includes('turboRegenUntil') &&
      sectionMarkup.includes('heatShieldUntil') &&
      sectionMarkup.includes('secondRollReady') &&
      !/stats\.turboRegenUntil\s*=/.test(sectionMarkup)
  );
  check(
    'UI: покупка идёт через /api/boosters, стейт берётся из ответа сервера',
    sectionMarkup.includes("apiRequest<ApiSyncResponse>('/api/boosters', 'POST', { action: 'buy', boosterKey })") &&
      sectionMarkup.includes('syncFromServer(res)') &&
      !/player\.chips\s*-=/.test(sectionMarkup)
  );
  check('UI: тап-таргет кнопки ≥ 44 px', sectionMarkup.includes('min-h-[44px]'));
  check('UI: без хардкод-hex (только токены темы)', !/#[0-9a-fA-F]{3,8}\b/.test(sectionMarkup));
  check(
    'размещение: новой плитки на столе нет',
    !/Магазин|booster/i.test(deskLinks)
  );
  check(
    'роут: POST /api/boosters только с action=buy и ключом бустера',
    router.includes('boosters') &&
      routeFile.includes("body.action !== 'buy'") &&
      routeFile.includes('boosterKey') &&
      !routeFile.includes('price')
  );
  check('клиент: метод buyBooster в src/lib/api.ts', apiLib.includes('buyBooster'));
  check(
    'миграций не нужно: состояние живёт в stats jsonb',
    !fs.existsSync(path.join(REPO, 'supabase/migrations/024_boosters.sql')) &&
      fs.readFileSync(path.join(REPO, 'api/_lib/gameEngine.ts'), 'utf8').includes('stats.turboRegenUntil') &&
      fs.readFileSync(path.join(REPO, 'api/_lib/gameEngine.ts'), 'utf8').includes('stats.boostersToday')
  );

  // ── Итог ────────────────────────────────────────────────────────────────
  console.log('');
  if (fail > 0) {
    console.log(`FAILED: ${fail} из ${pass + fail}`);
    console.log(`  ${failures.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`OK: ${pass} проверок, 0 fail`);
})().catch((err) => {
  Math.random = realRandom;
  console.error('QA упал с исключением:', err);
  process.exit(1);
});
