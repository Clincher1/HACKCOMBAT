import type { WeeklyGoalDefinition, WeeklyGoalKey, WeeklyGoalReward, WeeklyGoalsState } from './types';
import { GAME_DAY_UTC_OFFSET_MINUTES } from './mechanics';

/**
 * «Недельные задания» (v2.0, пакет E) — три цели на неделю с ручным сбором.
 *
 * Отдельная петля поверх уже существующих, как и цели дня:
 *   • цели дня — быстрый цикл на UTC-сутках;
 *   • недельные — медленный цикл: неделя по игровым суткам (UTC+3), сброс в
 *     понедельник 00:00, недоделанное не переносится;
 *   • прогресс считает только сервер из уже проверенных событий (успешный
 *     взлом, успешный контракт, любой подтверждённый день активности).
 *
 * Что здесь зафиксировано (баланс-таблица пакета E, утверждена владельцем):
 *   1. Ровно три цели, доска ФИКСИРОВАННАЯ (не рандом): объём взломов, объём
 *      контрактов и «серия» — активность в разные дни недели. Серия — самая
 *      дорогая цель, потому что требует возвращаться несколько дней.
 *   2. Потолок недели ≈ 3 дня целей дня: 24 Chips + 4 Crypto + 1 предмет,
 *      при этом 3 дня целей дают 27–39 Chips и 9 Crypto. Денег (Data) и XP в
 *      награде нет вовсе — никаких доходных множителей (правило 3).
 *   3. Крипто-чип — трофей за 10 недельных заданий НАКОПИТЕЛЬНО (счётчик не
 *      обнуляется со сменой недели), не чаще одного раза и без дублей.
 */

/** Версия формата stats.weeklyGoals. Меняется только вместе с миграцией чтения. */
export const WEEKLY_GOALS_VERSION = 1;

/** Сколько целей на недельной доске. */
export const WEEKLY_GOALS_PER_WEEK = 3;

/** Чипы за полный сбор недели не добавляются: потолок держим наградами целей. */
export const WEEKLY_GOALS_FULL_SET_ITEM = true;

/** Трофей: сколько недельных заданий нужно собрать накопительно. */
export const WEEKLY_TROPHY_GOALS = 10;

/**
 * Границы тиров — те же, что у целей дня (1–9 / 10–19 / 20+), чтобы игрок не
 * переучивался: сложность растёт ступенькой, а не «незаметно».
 */
export const WEEKLY_GOAL_TIERS = [
  { index: 0, minLevel: 1, maxLevel: 9, title: 'стажёр' },
  { index: 1, minLevel: 10, maxLevel: 19, title: 'оператор' },
  { index: 2, minLevel: 20, maxLevel: Number.POSITIVE_INFINITY, title: 'легенда' },
] as const;

/**
 * Таргеты по тирам: [1–9, 10–19, 20+].
 *
 * Откуда цифры (сравниваем с дневными таргетами целей дня):
 *   • hacks 10/16/24 — при дневной норме 2/3/4 это 2–5 дней активности;
 *   • contracts 8/12/16 — при дневной норме 2/3/4 это 4–5 дней;
 *   • active_days 3/4/5 из 7 — серия: засчитывается ЛЮБОЙ подтверждённый день
 *     (тап после античита, взлом, контракт, собранная цель дня), поэтому цель
 *     не требует «нового» действия, только возвращения.
 * Неделя не должна закрываться за один вечер — но и не должна превращаться в
 * работу: максимум по объёму даёт ~5 дней по дневной норме.
 */
export const WEEKLY_GOAL_TARGETS: Record<WeeklyGoalKey, readonly [number, number, number]> = {
  hacks: [10, 16, 24],
  contracts: [8, 12, 16],
  active_days: [3, 4, 5],
};

/**
 * Награда за цель: только Chips и Crypto.
 *
 * Итого за неделю 24 Chips + 4 Crypto — это 62–89% от трёх дней целей дня
 * (27–39 Chips, 9 Crypto) и 11–17% недельного дохода чипов (140–210). Полный
 * сбор трёх целей даёт один расходник из общего пула, как у целей дня.
 */
export const WEEKLY_GOAL_REWARDS: Record<WeeklyGoalKey, WeeklyGoalReward> = {
  hacks: { chips: 6, crypto: 1 },
  contracts: { chips: 8, crypto: 1 },
  active_days: { chips: 10, crypto: 2 },
};

/** Порядок доски фиксирован: он же порядок карточек в UI и индекс в API. */
export const WEEKLY_GOAL_POOL: readonly WeeklyGoalKey[] = ['hacks', 'contracts', 'active_days'];

// ============================================================================
// ТЕЛЕМЕТРИЯ ВОРОНКИ (v2.1) — только читаемые метки, экономику не трогаем
// ----------------------------------------------------------------------------
// Код цели W1/W2/W3 нужен, чтобы в client_events «открыл доску → забрал W2 →
// получил отказ NOT_READY по W3» читалось одной линией, без расшифровки текстов.
// Код привязан к КЛЮЧУ цели, а не к позиции на экране: перестановка карточек
// когда-нибудь не сломает историю.
// ============================================================================

export type WeeklyGoalCode = 'W1' | 'W2' | 'W3';

export const WEEKLY_GOAL_CODES: Record<WeeklyGoalKey, WeeklyGoalCode> = {
  hacks: 'W1',
  contracts: 'W2',
  active_days: 'W3',
};

/** Код цели по ключу; неизвестный ключ — 'W?' (не падаем и не врём кодом). */
export function weeklyGoalCode(key: unknown): WeeklyGoalCode | 'W?' {
  if (typeof key !== 'string') return 'W?';
  return key in WEEKLY_GOAL_CODES ? WEEKLY_GOAL_CODES[key as WeeklyGoalKey] : 'W?';
}

/** Код цели по индексу на доске (0–2) — именно индекс присылает клиент в API. */
export function weeklyGoalCodeByIndex(index: unknown): WeeklyGoalCode | 'W?' {
  // Number(null) === 0 и Number('') === 0 — «пустой» индекс не должен выглядеть
  // как первая цель доски: в телеметрии это была бы тихая ложь.
  if (index === null || index === undefined || index === '' || typeof index === 'boolean') return 'W?';
  const position = Number(index);
  if (!Number.isInteger(position) || position < 0 || position >= WEEKLY_GOAL_POOL.length) return 'W?';
  return weeklyGoalCode(WEEKLY_GOAL_POOL[position]);
}

/**
 * Тексты отказов `claim_weekly_goal` — единственный источник правды.
 *
 * Сервер отдаёт клиенту именно эти строки (describeWeeklyGoalClaimError), а
 * телеметрия по ним восстанавливает КОД отказа. Держим таблицу в shared, чтобы
 * текст и код не разъехались: QA проверяет, что каждый текст мапится обратно.
 */
export const WEEKLY_CLAIM_ERROR_TEXTS = {
  ALREADY_CLAIMED: 'Награда за эту цель уже получена',
  NOT_READY: 'Цель ещё не выполнена',
  WEEK_CHANGED: 'Неделя сменилась — доска обновилась, обнови экран',
  NO_BOARD: 'Недельная доска ещё не создана — обнови экран',
  BAD_INDEX: 'Такой цели нет на этой неделе',
  BAD_REWARD: 'Недельные задания: некорректная награда',
  ITEM_SOURCE: 'Предмет не выдан: источник не разрешён (нужна миграция 024)',
} as const;

export type WeeklyClaimErrorCode = keyof typeof WEEKLY_CLAIM_ERROR_TEXTS | 'UNKNOWN';

/** Код отказа по тексту, который увидел клиент. Неизвестный текст — 'UNKNOWN'. */
export function weeklyClaimErrorCode(message: unknown): WeeklyClaimErrorCode {
  if (typeof message !== 'string' || message.length === 0) return 'UNKNOWN';
  for (const [code, text] of Object.entries(WEEKLY_CLAIM_ERROR_TEXTS)) {
    if (message.includes(text)) return code as WeeklyClaimErrorCode;
  }
  return 'UNKNOWN';
}

export const WEEKLY_GOALS: Record<WeeklyGoalKey, WeeklyGoalDefinition> = {
  hacks: {
    key: 'hacks',
    title: 'Вскрыть неделю',
    description: 'Заверши {target} взлома за неделю: сессии без вскрытых узлов не считаются.',
    hint: 'Можно за 2–3 плотные сессии',
  },
  contracts: {
    key: 'contracts',
    title: 'Закрыть контракты',
    description: 'Доведи до успеха {target} контрактов за неделю — провал не считается.',
    hint: 'Это 4–5 дней по дневной норме',
  },
  active_days: {
    key: 'active_days',
    title: 'Держать темп',
    description: 'Зайди и сделай хоть что-то в {target} разных дня недели.',
    hint: 'Серия: разные дни, не подряд',
  },
};

const WEEKLY_KEYS = new Set<string>(WEEKLY_GOAL_POOL);

export function isWeeklyGoalKey(value: unknown): value is WeeklyGoalKey {
  return typeof value === 'string' && WEEKLY_KEYS.has(value);
}

export function getWeeklyGoalDefinition(key: string): WeeklyGoalDefinition | undefined {
  return isWeeklyGoalKey(key) ? WEEKLY_GOALS[key] : undefined;
}

/** Индекс тира по уровню игрока: 0 → 1–9, 1 → 10–19, 2 → 20+. */
export function weeklyGoalTierIndex(level: number): 0 | 1 | 2 {
  const safe = Math.max(1, Math.floor(Number(level) || 1));
  if (safe <= 9) return 0;
  if (safe <= 19) return 1;
  return 2;
}

/** Таргет цели для уровня игрока. */
export function weeklyGoalTarget(key: WeeklyGoalKey, level: number): number {
  return WEEKLY_GOAL_TARGETS[key][weeklyGoalTierIndex(level)];
}

export function getWeeklyGoalReward(key: WeeklyGoalKey): WeeklyGoalReward {
  return WEEKLY_GOAL_REWARDS[key];
}

/** Сумма наград за неделю: используется в UI-подписи и в QA-потолке. */
export function weeklyGoalsTotalReward(): WeeklyGoalReward {
  return WEEKLY_GOAL_POOL.reduce<WeeklyGoalReward>(
    (total, key) => ({
      chips: total.chips + WEEKLY_GOAL_REWARDS[key].chips,
      crypto: total.crypto + WEEKLY_GOAL_REWARDS[key].crypto,
    }),
    { chips: 0, crypto: 0 }
  );
}

/** Описание цели с подставленным таргетом — UI ничего не считает. */
export function describeWeeklyGoal(key: WeeklyGoalKey, target: number): string {
  const def = WEEKLY_GOALS[key];
  return def ? def.description.replace('{target}', String(Math.max(0, Math.floor(target)))) : '';
}

/**
 * Доска на неделю: таргеты фиксируются при создании. Прокачка уровня среди
 * недели не делает уже начатую цель дороже — иначе игрок наказывался бы за рост.
 */
export function buildWeeklyGoalsBoard(level: number): WeeklyGoalsState['goals'] {
  return WEEKLY_GOAL_POOL.map((key) => ({
    key,
    target: weeklyGoalTarget(key, level),
    progress: 0,
    claimed: false,
    days: key === 'active_days' ? [] : undefined,
  }));
}

/** Номер ISO-недели для даты, уже сдвинутой в игровые сутки. */
function isoWeekKeyFromShifted(shiftedMs: number): string {
  const date = new Date(shiftedMs);
  // ISO: неделя принадлежит году четверга. Считаем понедельник недели, затем
  // ищем четверг этой недели, чтобы корректно перейти через 1 января.
  const dow = (date.getUTCDay() + 6) % 7; // 0 = понедельник
  const monday = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - dow);
  const thursday = new Date(monday + 3 * 86_400_000);
  const year = thursday.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.floor((thursday.getTime() - jan1) / 86_400_000 / 7) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/**
 * Ключ игровой недели (UTC+3, сброс в понедельник 00:00).
 *
 * Важно: неделя живёт по ИГРОВЫМ суткам (UTC+3), как просил владелец, хотя цели
 * дня исторически считаются по UTC. Смена weekKey — единственный триггер сброса
 * доски; недоделанные цели не переносятся.
 */
export function getGameWeekKey(nowMs: number = Date.now()): string {
  return isoWeekKeyFromShifted(nowMs + GAME_DAY_UTC_OFFSET_MINUTES * 60_000);
}

/** Границы игровой недели [start, end) в миллисекундах — для таймера «до сброса». */
export function getGameWeekBoundsMs(nowMs: number = Date.now()): { start: number; end: number } {
  const shifted = nowMs + GAME_DAY_UTC_OFFSET_MINUTES * 60_000;
  const date = new Date(shifted);
  const dow = (date.getUTCDay() + 6) % 7;
  const mondayShifted = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() - dow
  );
  const start = mondayShifted - GAME_DAY_UTC_OFFSET_MINUTES * 60_000;
  return { start, end: start + 7 * 86_400_000 };
}

/**
 * Сколько дней недели уже отмечено. Считаем только дни внутри текущей недели:
 * список чистится при смене weekKey, но битые ключи из jsonb не должны
 * надувать прогресс выше таргета.
 */
export function countActiveDays(days: unknown): number {
  if (!Array.isArray(days)) return 0;
  const unique = new Set(days.filter((day) => typeof day === 'string' && day.length === 10));
  return unique.size;
}
