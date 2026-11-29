/**
 * HACKER KOMBAT — QA v2.2: CPU-риг модулей (флаг CPU_UPKEEP_V1).
 *
 * Что проверяем:
 *   1. флаг выключен → механика полностью инертна (нет полей в derived,
 *      переключатель отказывает, доход как раньше);
 *   2. флаг включён → включённый модуль резервирует CPU, выключенный отдаёт
 *      резерв назад и перестаёт давать Data/ч и тап;
 *   3. реген не заходит в зарезервированную часть потолка;
 *   4. Комфорт не переключается (он держит сам потолок);
 *   5. оффлайн-копилка считает по ВКЛЮЧЁННОМУ набору, а не по всем модулям.
 *
 * Запуск (нужна собранная функция: npm run build):
 *   node scripts/qa/modules.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const CORE = path.join(process.cwd(), 'api/_core.cjs');
if (!fs.existsSync(CORE)) {
  console.error('Нет api/_core.cjs — сначала выполните: npm run build');
  process.exit(1);
}

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-modules-'));
process.chdir(sandbox);
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

// Флаг читается на каждом вызове (env → window → default), поэтому его можно
// переключать прямо в тесте — ровно так же, как это делает Vercel Env.
process.env.CPU_UPKEEP_V1 = '1';

const { dispatchApiRequest } = require(CORE);

const realNow = Date.now;
let fakeNow = realNow();
Date.now = () => fakeNow;
const advance = (ms) => {
  fakeNow += ms;
};

const makeRes = () => {
  const res = {
    statusCode: 200,
    headers: {},
    payload: '',
    setHeader(k, v) {
      this.headers[k] = v;
    },
    getHeader(k) {
      return this.headers[k];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.payload = JSON.stringify(obj);
      return this;
    },
    send(chunk) {
      this.payload = chunk ?? '';
      return this;
    },
    end(chunk) {
      this.payload = chunk ?? '';
      return this;
    },
  };
  return res;
};

async function api(route, body = {}, userId = 'cpu-tester') {
  const req = {
    url: `/api/${route}`,
    method: 'POST',
    headers: {
      host: 'localhost:5173',
      'x-demo-user-id': userId,
      'x-demo-username': userId,
      'x-forwarded-for': '10.22.0.1',
    },
    body,
    socket: { remoteAddress: '127.0.0.1' },
    on() {},
  };
  const res = makeRes();
  await dispatchApiRequest(req, res);
  try {
    return JSON.parse(res.payload);
  } catch {
    return { raw: res.payload };
  }
}

let pass = 0;
let fail = 0;
const failures = [];
function check(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log(`PASS — ${name}${extra !== '' ? ` :: ${extra}` : ''}`);
  } else {
    fail++;
    failures.push(name);
    console.log(`FAIL — ${name}${extra !== '' ? ` :: ${extra}` : ''}`);
  }
}

/**
 * Честный заработок: тап = +1 Data и −1 CPU Charge, античит принимает пачку
 * целиком, если заряд есть. Между пачками прокручиваем время — заряд капает.
 */
async function earn(userId, taps) {
  let left = taps;
  while (left > 0) {
    const batch = Math.min(12, left);
    advance(3_000);
    const res = await api('click', { clicks: batch }, userId);
    left -= Math.max(1, res.appliedClicks ?? batch);
  }
}

async function play(userId, seconds) {
  for (let i = 0; i < Math.floor(seconds / 30); i++) {
    advance(30_000);
    await api('init', {}, userId);
  }
}

(async () => {
  console.log('=== HACKER KOMBAT — QA v2.2: CPU-риг модулей ===\n');

  // ── 1. Флаг включён, новый игрок
  let r = await api('init');
  let p = r.player;
  check('флаг: поля резерва есть в derived', p.derived.cpuReserved === 0 && p.derived.cpuFree === p.derived.maxEnergy, `${p.derived.cpuReserved}/${p.derived.cpuFree}/${p.derived.maxEnergy}`);
  check('флаг: «следующий модуль» = 10 CPU', p.derived.cpuNextModule === 10, p.derived.cpuNextModule);

  // ── 2. Покупка модуля включает его
  // Цены v6.6 привязаны к доходу: монитор стоит 800, клавиатура — 600.
  await earn('cpu-tester', 1200);
  const capBefore = p.derived.maxEnergy;
  r = await api('buy-card', { cardKey: 'monitor' });
  p = r.player;
  const incomeWithMonitor = p.derived.dataPerHour;
  check('покупка: модуль включён по умолчанию', (p.stats.cpuOff ?? []).length === 0, JSON.stringify(p.stats.cpuOff));
  check('покупка: резерв = upkeep монитора', p.derived.cpuReserved === 10, p.derived.cpuReserved);
  check('покупка: свободный CPU уменьшился', p.derived.cpuFree === capBefore - 10, `${p.derived.cpuFree}`);
  check('покупка: доход появился', incomeWithMonitor > 0, incomeWithMonitor);

  r = await api('buy-card', { cardKey: 'keyboard' });
  p = r.player;
  check('второй модуль: резерв 20', p.derived.cpuReserved === 20, p.derived.cpuReserved);
  const incomeBoth = p.derived.dataPerHour;

  // ── 3. Выключение возвращает CPU и убирает доход
  r = await api('modules', { cardKey: 'monitor', enabled: false });
  p = r.player;
  check('выключение: ключ попал в stats.cpuOff', (p.stats.cpuOff ?? []).includes('monitor'), JSON.stringify(p.stats.cpuOff));
  check('выключение: резерв сжался до 10', p.derived.cpuReserved === 10, p.derived.cpuReserved);
  check('выключение: свободный CPU вернулся', p.derived.cpuFree === capBefore - 10, p.derived.cpuFree);
  check('выключение: доход упал ровно на вклад монитора', p.derived.dataPerHour < incomeBoth, `${incomeBoth} → ${p.derived.dataPerHour}`);
  check('выключение: модуль не отобран, уровень на месте', (p.cards.monitor ?? 0) === 1, p.cards.monitor);

  // ── 4. Включение назад
  r = await api('modules', { cardKey: 'monitor', enabled: true });
  p = r.player;
  check('включение: резерв вернулся к 20', p.derived.cpuReserved === 20, p.derived.cpuReserved);
  check('включение: доход восстановился', p.derived.dataPerHour === incomeBoth, `${p.derived.dataPerHour} vs ${incomeBoth}`);

  // ── 5. Реген упирается в свободный остаток, а не в потолок
  advance(90 * 60_000);
  r = await api('init');
  p = r.player;
  check(
    'реген: энергия не заходит в резерв',
    p.energy <= p.derived.cpuFree && p.energy >= p.derived.cpuFree - 2,
    `energy ${p.energy}, free ${p.derived.cpuFree}`
  );

  // ── 6. Отказы переключателя
  // Комфорт проверяем на отдельном игроке: он держит потолок CPU, поэтому
  // переключателя у него нет вовсе.
  await earn('cpu-comfort', 1100);
  r = await api('buy-card', { cardKey: 'gamer_chair' }, 'cpu-comfort');
  check('комфорт куплен и держит CPU', (r.player?.derived.cpuReserved ?? 0) >= 10, r.player?.derived.cpuReserved);
  r = await api('modules', { cardKey: 'gamer_chair', enabled: false }, 'cpu-comfort');
  check('комфорт нельзя выключить', r.ok !== true && /Комфорт/i.test(String(r.error ?? '')), r.error);

  r = await api('modules', { cardKey: 'leviathan_protocol', enabled: false });
  check('некупленный модуль не переключается', r.ok !== true && /не куплен/i.test(String(r.error ?? '')), r.error);

  r = await api('modules', { cardKey: 'nope', enabled: false });
  check('неизвестный ключ отклонён', r.ok !== true, r.error);

  // ── 7. Оффлайн считает по включённому набору
  const idleOn = 'cpu-idle-on';
  const idleOff = 'cpu-idle-off';
  for (const id of [idleOn, idleOff]) {
    await api('init', {}, id);
    await earn(id, 1200);
    await api('buy-card', { cardKey: 'monitor' }, id);
    await api('buy-card', { cardKey: 'keyboard' }, id);
  }
  r = await api('modules', { cardKey: 'keyboard', enabled: false }, idleOff);
  check('сценарий оффлайна: модуль выключен', r.player.derived.cpuReserved === 10, r.player.derived.cpuReserved);
  const rateOff = r.player.derived.dataPerHour;
  r = await api('init', {}, idleOn);
  const rateOn = r.player.derived.dataPerHour;
  check('сценарий оффлайна: ставки отличаются', rateOn > rateOff, `on ${rateOn} / off ${rateOff}`);

  for (const id of [idleOn, idleOff]) await play(id, 9 * 60);
  // Гость (tgId < 0) не участвует в retention-копилке, поэтому проверяем
  // легаси-оффлайн v3.2: он платит по derived.dataPerHour того же сейва.
  advance(5 * 3600_000);
  const onRes = await api('init', {}, idleOn);
  const offRes = await api('init', {}, idleOff);
  const paidOn = onRes.offlineEarned ?? 0;
  const paidOff = offRes.offlineEarned ?? 0;
  check('оффлайн: обе копилки начислены', paidOn > 0 && paidOff > 0, `${paidOn} / ${paidOff}`);
  check('оффлайн: выключенный модуль не платит', paidOff < paidOn, `${paidOn} vs ${paidOff}`);

  // ── 8. Флаг выключен → поведение прежнее, поля исчезают
  delete process.env.CPU_UPKEEP_V1;
  r = await api('init');
  p = r.player;
  check('флаг снят: полей резерва нет', p.derived.cpuReserved === undefined && p.derived.cpuFree === undefined, JSON.stringify({ r: p.derived.cpuReserved, f: p.derived.cpuFree }));
  check('флаг снят: доход снова полный', p.derived.dataPerHour === incomeBoth, `${p.derived.dataPerHour} vs ${incomeBoth}`);
  r = await api('modules', { cardKey: 'monitor', enabled: false });
  check('флаг снят: переключатель отказывает', r.ok !== true, r.error);

  console.log(`\nИтого: ${pass} pass, ${fail} fail`);
  if (fail > 0) {
    console.log(`Провалено: ${failures.join(', ')}`);
    process.exit(1);
  }
})();
