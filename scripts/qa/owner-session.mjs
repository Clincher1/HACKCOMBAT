/**
 * HACKER KOMBAT — QA: сессия после включения флагов ECONOMY_V2 + CPU_UPKEEP_V1.
 *
 * Гоняет РЕАЛЬНЫЙ движок (api/_core.cjs), а не модель: те же хендлеры init /
 * missions / click / buy-card / modules, что отвечают в проде.
 *
 *   1. ВЛАДЕЛЕЦ. Снимок реального аккаунта (L3, xp 1594, 17 ачивок, 2 апгрейда
 *      базы, 53 heat, 102 rep) в состоянии «после сброса»: 250 Data, 0 карточек.
 *      15 минут игры: вехи уровней, первая денежная дилемма, первая CPU-дилемма.
 *   2. ЭТАЛОН. Фреш-аккаунт L1 (250 Data), 60 минут: время до L2 и до L5.
 *   3. АЛЕРТ CPU. Попытка включить модуль, на который не хватает свободного CPU:
 *      ожидаем отказ с текстом «Не хватает CPU: модулю нужно X, свободно Y».
 *
 * Запуск (нужна собранная функция: npm run build):
 *   node scripts/qa/owner-session.mjs
 */
import { execFileSync } from 'node:child_process';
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

// Ровно те две переменные, что стоят в Vercel Env прода с деплоя флагов.
process.env.ECONOMY_V2 = '1';
process.env.CPU_UPKEEP_V1 = '1';
process.env.BOT_TOKEN = '123456789:AAFakeTokenOwnerSessionQa_77';

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-owner-session-'));
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VITE_SUPABASE_URL;
process.chdir(sandbox);

const nodeCrypto = await import('node:crypto');

// Цены и пассив считаем теми же функциями, что и сервер: «дилемма» должна быть
// состоянием витрины, а не арифметикой QA-скрипта.
const catBuild = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-owner-cat-'));
const catEntry = path.join(catBuild, 'cat.ts');
const rel = (name) => path.join(REPO, 'shared', name).split(path.sep).join('/');
fs.writeFileSync(
  catEntry,
  [
    `export { CARDS_CONFIG, getCardPrice, MAX_CARD_LEVEL } from '${rel('cards.config.ts')}';`,
    `export { economyV2PassivePerHour } from '${rel('economy.v2.config.ts')}';`,
    `export { cardCpuUpkeep } from '${rel('modules.config.ts')}';`,
    '',
  ].join('\n')
);
const catBundle = path.join(catBuild, 'cards.cjs');
execFileSync(
  'npx',
  ['esbuild', catEntry, '--bundle', '--platform=node', '--format=cjs', `--outfile=${catBundle}`, '--log-level=warning'],
  { cwd: REPO, stdio: 'inherit' }
);
const shop = require(catBundle);

// ── Детерминизм ─────────────────────────────────────────────────────────────
// Шанс успеха контракта — Math.random. Без фиксированного ГПСЧ два прогона
// давали разные вехи, и числа в отчёте нельзя было воспроизвести.
let seed = 0x9e3779b9;
Math.random = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ── Часы ────────────────────────────────────────────────────────────────────
let fakeNow = Date.UTC(2026, 10, 30, 12, 0, 0);
Date.now = () => fakeNow;
const nowIso = () => new Date(fakeNow).toISOString();
const tick = (sec) => {
  fakeNow += sec * 1000;
};

// ── Игроки ──────────────────────────────────────────────────────────────────
const OWNER = 6623819182; // реальный tg_id владельца (ADMIN_TG_IDS)
const FRESH = 9900099111; // эталонный фреш-аккаунт
const CPU_CASE = 7712345671; // парк модулей для проверки алерта

const OWNER_ACHIEVEMENTS = [
  'card_first_max', 'card_level_15', 'click_sprinter_500', 'coffee_break', 'data_millionaire',
  'energy_overcharge_2500', 'first_base', 'first_boot', 'first_chip', 'first_mission',
  'first_upgrade', 'heat_survivor', 'mission_fail', 'missions_veteran_15', 'tabs_tourist',
  'true_millionaire_1m', 'white_hat_path',
];

/** Снимок владельца из прода (29.11) в состоянии «после сброса правки А». */
const ownerRecord = {
  id: `${OWNER}-qa`,
  tgId: OWNER,
  username: 'useryou2202',
  data: 250,
  crypto: 5,
  chips: 14,
  xp: 1594,
  energy: 2850,
  energyUpdated: nowIso(),
  heat: 53,
  rep: 102,
  prestigeCount: 0,
  cardTier: 1,
  clickBlockedUntil: null,
  dailyStreak: 3,
  lastDailyClaim: null,
  equippedSkin: 'solar',
  unlockedSkins: ['default', 'solar'],
  totalClicks: 1001,
  totalMissions: 20,
  lastPassiveClaim: nowIso(),
  lastClickBatchAt: 0,
  cards: {},
  team: [],
  pets: [],
  baseUpgrades: { coffee_machine: 6, standing_desk: 3 },
  activeMissions: [],
  availableMissionKeys: [],
  missionsRefreshedAt: new Date(0).toISOString(),
  achievements: OWNER_ACHIEVEMENTS,
  stats: {
    tutorialTabs: [],
    totalXpEarned: 0,
    missionFails: 0,
    missionTypes: [],
    syncCount: 0,
    cpuOff: [],
    lastSeenAt: nowIso(),
    economyV2Reset: true,
    economyV2ResetAt: nowIso(),
  },
};

const freshRecord = {
  ...ownerRecord,
  id: `${FRESH}-qa`,
  tgId: FRESH,
  username: 'freshqa',
  data: 250,
  crypto: 5,
  chips: 0,
  xp: 0,
  heat: 0,
  rep: 0,
  totalClicks: 0,
  totalMissions: 0,
  dailyStreak: 0,
  equippedSkin: 'default',
  unlockedSkins: ['default'],
  baseUpgrades: {},
  achievements: [],
  stats: { tutorialTabs: [], totalXpEarned: 0, missionFails: 0, missionTypes: [], syncCount: 0, cpuOff: [] },
};

// Парк дорогих модулей: upkeep 360–500 при потолке 1500 → часть честно выключена
// разрешением, и включение одной из них обязано упереться в свободный CPU.
// Покупки карточек делаем ЧЕРЕЗ API: локальный сейв нарочно не даёт подсунуть
// карточки напрямую, поэтому честный путь — купить их на богатом аккаунте.
const cpuCase = {
  ...freshRecord,
  id: `${CPU_CASE}-qa`,
  tgId: CPU_CASE,
  username: 'cpuqa',
  data: 20_000_000,
  // Парк собираем из сейва: модули уже куплены, а маркер сброса стоит — иначе
  // первый init обнулил бы и деньги, и карточки.
  cards: Object.fromEntries(shop.CARDS_CONFIG.map((c) => [c.key, 1])),
  stats: { ...freshRecord.stats, economyV2Reset: true },
};

const writeDb = () =>
  fs.writeFileSync(
    path.join(sandbox, '.local-db.json'),
    JSON.stringify({
      playersByTgId: {
        [String(OWNER)]: ownerRecord,
        [String(FRESH)]: freshRecord,
        [String(CPU_CASE)]: cpuCase,
      },
    })
  );
writeDb();

const { dispatchApiRequest } = require(CORE);

function signInitData(tgId) {
  const params = new URLSearchParams();
  params.set('auth_date', String(Math.floor(Date.now() / 1000)));
  params.set('query_id', `QA_SESSION_${tgId}`);
  params.set('user', JSON.stringify({ id: tgId, first_name: 'QA', username: `qa${tgId}` }));
  const pairs = [];
  params.forEach((v, k) => pairs.push(`${k}=${v}`));
  pairs.sort((a, b) => a.localeCompare(b));
  const secret = nodeCrypto.createHmac('sha256', 'WebAppData').update(process.env.BOT_TOKEN).digest();
  params.set('hash', nodeCrypto.createHmac('sha256', secret).update(pairs.join('\n')).digest('hex'));
  return params.toString();
}

let ip = 0;
async function call(route, body, tg) {
  const req = {
    url: `/api/${route}`,
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      host: 'localhost:5173',
      'x-demo-user-id': String(tg),
      'x-demo-username': `qa${tg}`,
      'x-telegram-init-data': signInitData(tg),
      'x-forwarded-for': `10.98.0.${(ip++ % 200) + 1}`,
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

/** Следующий шаг каждой карточки по цене самого сервера. */
function steps(snap) {
  const derived = snap.derived ?? {};
  const cards = snap.cards ?? {};
  const out = [];
  for (const card of shop.CARDS_CONFIG) {
    const level = Number(cards[card.key] ?? 0);
    if (level >= (derived.maxCardLevel ?? shop.MAX_CARD_LEVEL)) continue;
    const price = shop.getCardPrice(
      card,
      level,
      derived.totalCardLevels ?? 0,
      derived.cardPriceDiscountPct ?? 0,
      derived.level
    );
    out.push({ key: card.key, price, level });
  }
  return out.sort((a, b) => a.price - b.price);
}

const fmtT = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

async function playSession(tg, horizonMinutes, label) {
  const milestones = {};
  const log = [];
  let dilemmaMoney = null;
  let dilemmaCpu = null;

  const errors = new Set();
  let snap = (await call('init', {}, tg)).player;
  let startLevel = snap.derived.level;
  // Пустая витрина контрактов = игрок ничего не запустит: просим окно офферов.
  if (!(snap.availableMissionKeys ?? []).length) {
    const refreshed = await call('missions', { action: 'refresh' }, tg);
    if (refreshed.player) snap = refreshed.player;
  }
  const noteLevel = (minute) => {
    const level = snap.derived.level;
    if (milestones[`L${level}`] === undefined) milestones[`L${level}`] = minute * 60;
  };
  milestones[`L${startLevel}`] = 0;

  for (let minute = 1; minute <= horizonMinutes; minute += 1) {
    tick(60);

    // 1. Клейм готовых контрактов.
    for (const mission of [...(snap.activeMissions ?? [])]) {
      if (new Date(mission.finishAt).getTime() <= fakeNow) {
        const res = await call('missions', { action: 'claim', missionId: mission.id }, tg);
        if (res.player) snap = res.player;
        noteLevel(minute);
      }
    }

    // 2. Запуск контрактов в свободные слоты (деньги на взнос и заряд проверяет движок).
    if ((snap.activeMissions ?? []).length < snap.derived.missionSlots) {
      for (const key of snap.availableMissionKeys ?? []) {
        if ((snap.activeMissions ?? []).length >= snap.derived.missionSlots) break;
        if ((snap.activeMissions ?? []).some((m) => m.missionKey === key)) continue;
        const res = await call('missions', { action: 'start', missionKey: key }, tg);
        if (res.player) snap = res.player;
        else if (res.error) errors.add(`start:${res.error}`);
      }
    }

    // 3. Клики: немного, заряд уходит на контракты (55 ⚡ за запуск тира 1).
    const clicked = await call('click', { clicks: 5 }, tg);
    if (clicked.player) snap = clicked.player;

    // 4. Витрина и дилеммы.
    const list = steps(snap);
    if (list.length >= 2) {
      const [a, b] = list;
      const affordable = list.filter((s) => s.price <= snap.data);
      // Дилемма = на руках ровно один доступный модуль из всей витрины:
      // приходится выбирать его, а второй по цене уже не по карману.
      if (!dilemmaMoney && affordable.length === 1) {
        dilemmaMoney = {
          at: minute * 60,
          a: a.key,
          aPrice: a.price,
          b: b.key,
          bPrice: b.price,
          onHand: Math.round(snap.data),
        };
      }
    }
    // CPU-дилемма: свободного CPU не хватает на модуль, который уже по деньгам.
    if (!dilemmaCpu && snap.derived.cpuNextModule !== undefined) {
      const affordable = list.find((s) => s.price <= snap.data);
      if (affordable && snap.derived.cpuNextModule > snap.derived.cpuFree) {
        dilemmaCpu = {
          at: minute * 60,
          needed: snap.derived.cpuNextModule,
          free: snap.derived.cpuFree,
          card: affordable.key,
        };
      }
    }

    // 5. Покупка самой дешёвой доступной карточки. Если после покупки на второй
    // по цене модуль уже не хватает — это и есть «пришлось выбирать».
    const buyable = list.find((s) => s.price <= snap.data);
    if (buyable && !dilemmaMoney && list[1] && snap.data - buyable.price < list[1].price) {
      dilemmaMoney = {
        at: minute * 60,
        a: buyable.key,
        aPrice: buyable.price,
        b: list[1].key,
        bPrice: list[1].price,
        onHand: Math.round(snap.data),
      };
    }
    if (buyable) {
      const res = await call('buy-card', { cardKey: buyable.key }, tg);
      if (res.player) snap = res.player;
    }

    noteLevel(minute);
    if (minute <= 5 || minute % 5 === 0 || milestones[`L${snap.derived.level}`] === minute * 60) {
      log.push({
        minute,
        level: snap.derived.level,
        xp: snap.xp,
        data: Math.round(snap.data),
        perHour: Math.round(snap.derived.dataPerHour),
        contractsPerHour: Math.round(snap.derived.contractsPerHour ?? 0),
        passive: Math.round(shop.economyV2PassivePerHour(snap.derived.totalCardLevels ?? 0)),
        cards: Object.keys(snap.cards ?? {}).length,
        cpu: `${snap.derived.cpuReserved}/${snap.derived.cpuReserved + snap.derived.cpuFree}`,
        energy: Math.round(snap.energy),
        maxEnergy: Math.round(snap.derived.maxEnergy),
        next: list[0] ? `${list[0].key} ${list[0].price}` : '—',
        second: list[1] ? `${list[1].key} ${list[1].price}` : '—',
      });
    }
  }

  if (errors.size) console.log(`   ! ошибки действий: ${[...errors].slice(0, 6).join(' | ')}`);
  return { label, milestones, dilemmaMoney, dilemmaCpu, log, final: snap, startLevel };
}

const printLog = (res) => {
  console.log(`\n— ${res.label}`);
  for (const r of res.log) {
    console.log(
      `   ${String(r.minute).padStart(2, ' ')} мин · L${r.level} · ${r.data.toLocaleString('ru-RU')} Data · ` +
        `${r.perHour.toLocaleString('ru-RU')}/ч (пассив ${r.passive} + контракты ${r.contractsPerHour}) · ` +
        `карточек ${r.cards} · CPU ${r.cpu} · ⚡${r.energy}/${r.maxEnergy} · далее ${r.next} / ${r.second}`
    );
  }
};

console.log('=== QA: реальный движок, ECONOMY_V2=1 + CPU_UPKEEP_V1=1 ===');

const ownerRun = await playSession(OWNER, 30, 'Владелец после сброса (старт L3, 250 Data, 0 карточек)');
const freshRun = await playSession(FRESH, 60, 'Эталон: фреш-аккаунт L1 (250 Data)');
printLog(ownerRun);
printLog(freshRun);

const at = (res, level) => (res.milestones[`L${level}`] === undefined ? 'не достигнут' : fmtT(res.milestones[`L${level}`]));

console.log('\n=== ИТОГ ===');
console.log(`Флаги в ответе: economyV2=${ownerRun.final.derived.economyV2}, CPU-поля=${ownerRun.final.derived.cpuFree !== undefined}, старт L${ownerRun.startLevel}, ачивок ${ownerRun.final.achievements.length}, карточек ${Object.keys(ownerRun.final.cards).length}`);
for (const lvl of [2, 3, 4, 5, 6]) {
  console.log(`L${lvl}: владелец ${at(ownerRun, lvl)} · эталон ${at(freshRun, lvl)}`);
}
console.log(
  `Денежная дилемма (владелец): ${
    ownerRun.dilemmaMoney
      ? `${ownerRun.dilemmaMoney.a} (${ownerRun.dilemmaMoney.aPrice}) vs ${ownerRun.dilemmaMoney.b} (${ownerRun.dilemmaMoney.bPrice}) на ${fmtT(ownerRun.dilemmaMoney.at)}, на руках ${ownerRun.dilemmaMoney.onHand}`
      : 'не возникла'
  }`
);
console.log(
  `CPU-дилемма (владелец): ${
    ownerRun.dilemmaCpu
      ? `нужно ${ownerRun.dilemmaCpu.needed}, свободно ${ownerRun.dilemmaCpu.free}, ждёт ${ownerRun.dilemmaCpu.card} — ${fmtT(ownerRun.dilemmaCpu.at)}`
      : 'не возникла'
  }`
);

// ── Алерт CPU ───────────────────────────────────────────────────────────────
let cpuInit = await call('init', {}, CPU_CASE);
cpuInit = await call('init', {}, CPU_CASE);
const d = cpuInit.player?.derived ?? {};
const parkSum = shop.CARDS_CONFIG.filter((c) => (cpuInit.player?.cards ?? {})[c.key] > 0).reduce((sum, c) => sum + shop.cardCpuUpkeep(c), 0);
console.log(`   запись: ${cpuInit.player?.username} · ${Math.round(cpuInit.player?.data ?? 0)} Data · карточек ${Object.keys(cpuInit.player?.cards ?? {}).length}, сумма upkeep ${parkSum}, tier ${cpuInit.player?.cardTier}`);
const offKeys = (cpuInit.player?.stats?.cpuOff ?? []).filter(Boolean);
console.log(
  `\nCPU-парк: потолок ${Math.round(d.maxEnergy ?? 0)} · держат ${d.cpuReserved} · свободно ${d.cpuFree} · ` +
    `следующий ${d.cpuNextModule} · выключено разрешением: ${offKeys.join(', ') || '—'}`
);
// Разрешение уже выключило часть парка (резерв — 90% потолка). Пробуем включать
// модули от самого тяжёлого и ловим первый отказ с числами.
let alertLine = 'ни одна попытка не упёрлась в CPU (проверка не воспроизвелась)';
for (const card of [...shop.CARDS_CONFIG].sort((a, b) => b.basePrice - a.basePrice)) {
  const res = await call('modules', { cardKey: card.key, enabled: true }, CPU_CASE);
  if (res.ok !== true && /CPU/u.test(res.error ?? '')) {
    alertLine = `включение «${card.key}» отклонено — «${res.error}»`;
    break;
  }
}
console.log(`Алерт CPU: ${alertLine}`);
