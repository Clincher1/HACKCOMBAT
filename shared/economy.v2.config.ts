/**
 * HACKER KOMBAT — кривая экономики v2 (правка А, за флагом ECONOMY_V2).
 * ----------------------------------------------------------------------------
 * Зачем файл существует. Старая кривая давала на третьем уровне владельца
 * 14 000 000 Data за несколько часов: награда контракта росла ×1.14 за уровень
 * ПОВЕРХ каталога в сотни тысяч, пассивный доход карточек — геометрической
 * прогрессией ×1.18 за покупку, а цены были привязаны к «модельному» доходу,
 * которого никто не получал. Итог: деньги переставали быть дефицитом на первом
 * часу и вопрос «что купить» исчезал вместе с ними.
 *
 * Что делает v2 — четыре правила, ровно по спецификации владельца:
 *   1. СТАРТ В СОТНЯХ. Глобальный множитель награды контракта `CONTRACT_SCALE`
 *      опускает стартовый доход с ~12 000 Data/ч до сотен Data/ч.
 *   2. МИЛЛИОН — СОБЫТИЕ. Награда растёт ×GROWTH за уровень игрока до
 *      CAP_LEVEL, дальше мягко (×LATE_GROWTH): первый миллион приходится на
 *      уровни 6–8, а не на стартовый экран. Точная точка — в QA-логе.
 *   3. ЦЕНА = ЧАСЫ. Шаг карточки с 6-го уровня стоит 1–2 часа фактического
 *      дохода игрока (см. pricing.config.ts → economyV2HourlyIncome).
 *      Уровни 1–5 остаются на прежней щедрой формуле: онбординг не трогаем.
 *   4. ПАССИВ — СТЕПЕНЬ, А НЕ УДВОЕНИЕ. `PASSIVE_BASE × (1 + уровни)^POWER`:
 *      каждая следующая покупка даёт всё меньший относительный прирост, поэтому
 *      самоускорения «купил — сразу купил ещё» на старте нет.
 *
 * Файл намеренно БЕЗ импортов: его читают cards.config, pricing.config,
 * mechanics и hack.config, и любой цикл между ними сломал бы клиентскую
 * сборку. Только числа и чистые функции.
 *
 * Выключенный флаг обязан быть инертным: ни одна из функций ниже не вызывается,
 * пока `isEconomyV2Enabled()` (shared/config.ts) не вернула true.
 */

/**
 * Глобальный множитель награды контракта.
 *
 * 0.05 — из замера старой кривой: тир-1 контракт на L1 давал ~12 000 Data/ч
 * (33 запуска в час по цене CPU). При 0.05 те же запуски дают ~275 Data/ч,
 * плюс пассив стола ~276 Data/ч — итого 551 Data/ч на первом экране
 * (QA-замер: scripts/qa/economy-v2.mjs, минута 0).
 */
export const ECONOMY_V2_CONTRACT_SCALE = 0.05;

/**
 * Рост награды за уровень игрока на «онбординговом» отрезке.
 *
 * Подобран по симуляции: при 4.0 первый миллион накопленного приходится на
 * 7-й уровень (~2 часа игры), то есть на «событие», а не на стартовый экран.
 * 3.5 сдвигало веху на конец 8-го уровня, 5.0 — на 7-й, но с более резкими
 * скачками цен после апа.
 */
export const ECONOMY_V2_LEVEL_GROWTH = 4;

/** До какого уровня действует ECONOMY_V2_LEVEL_GROWTH (дальше — мягкий рост). */
export const ECONOMY_V2_CAP_LEVEL = 10;

/**
 * Рост после CAP_LEVEL. Эндгейм не должен превращаться в 10^19 за контракт,
 * но уровни обязаны оставаться осмысленными: 1.42 за уровень — это ×35 за
 * десять уровней, а не ×2 000 000.
 */
export const ECONOMY_V2_LATE_GROWTH = 1.42;

/** Пассивный доход на нуле карточек: стол уже что-то приносит. */
export const ECONOMY_V2_PASSIVE_BASE = 120;

/**
 * Показатель степени пассива. 1 < POWER < 2 — рост есть, но затухающий:
 * 48 уровней карточек дают ×~79 к базе, 480 — ×~1 340, а не ×39 000, как у
 * геометрической суммы старой формулы.
 */
export const ECONOMY_V2_PASSIVE_POWER = 1.2;

/**
 * Насколько пассив подтягивается за уровнем игрока (1 + LEVEL_LINK × (L - 1)).
 * Без этой связки на 8 уровне карточки давали бы 0.3% дохода и были бы мёртвым
 * грузом; со связкой — около 10%: заметно, но не отменяет примат контрактов.
 */
export const ECONOMY_V2_PASSIVE_LEVEL_LINK = 0.5;

/** До какого уровня карточки цена считается по старой (щедрой) формуле. */
export const ECONOMY_V2_FREE_CARD_LEVELS = 5;

/** Часы фактического дохода за один шаг карточки: 1.1 ч на 6-м уровне → 2 ч на 50-м. */
export const ECONOMY_V2_PRICE_HOURS_MIN = 1.1;
export const ECONOMY_V2_PRICE_HOURS_STEP = 0.018;
export const ECONOMY_V2_PRICE_HOURS_MAX = 2;

/**
 * Награда контракта: во сколько раз она умножается на уровне игрока.
 *
 * Не зависит от карточек, места работы и престижа — те множители движок
 * накладывает сам. Здесь только «уровневая» составляющая.
 */
export function economyV2RewardScale(level: number): number {
  const raw = Number(level);
  const safe = Number.isFinite(raw) ? Math.max(1, Math.floor(raw)) : 1;
  const early = Math.min(safe, ECONOMY_V2_CAP_LEVEL);
  const late = Math.max(0, safe - ECONOMY_V2_CAP_LEVEL);
  const scale =
    ECONOMY_V2_CONTRACT_SCALE *
    Math.pow(ECONOMY_V2_LEVEL_GROWTH, early - 1) *
    Math.pow(ECONOMY_V2_LATE_GROWTH, late);
  // Страховка от Infinity в JSON: значения выше 1e300 всё равно никем не
  // достигаются, но ответ API обязан остаться сериализуемым.
  return Math.min(1e300, Math.max(1e-6, scale));
}

/**
 * Пассивный доход стола, Data/ч.
 *
 * @param cardLevels суммарные уровни ВКЛЮЧЁННЫХ модулей (CPU-риг не даёт
 *                   выключенному модулю приносить доход — так же, как раньше)
 * @param playerLevel уровень игрока: связка «пассив × уровень» (см. LEVEL_LINK)
 */
export function economyV2PassivePerHour(cardLevels: number, playerLevel: number): number {
  const levels = Math.max(0, Number(cardLevels) || 0);
  const level = Math.max(1, Math.floor(Number(playerLevel) || 1));
  const levelLink = 1 + ECONOMY_V2_PASSIVE_LEVEL_LINK * (level - 1);
  const passive = ECONOMY_V2_PASSIVE_BASE * Math.pow(1 + levels, ECONOMY_V2_PASSIVE_POWER) * levelLink;
  return Math.round(passive * 10) / 10;
}

/** Часы дохода за шаг карточки на этом уровне карточки (только для уровней > FREE). */
export function economyV2PriceHours(cardLevel: number): number {
  const safe = Math.max(0, Math.floor(Number(cardLevel) || 0));
  const hours = ECONOMY_V2_PRICE_HOURS_MIN + ECONOMY_V2_PRICE_HOURS_STEP * safe;
  return Math.min(ECONOMY_V2_PRICE_HOURS_MAX, hours);
}

/**
 * Поправка «класс железа» к часам цены.
 *
 * Без неё все 48 карточек на одном уровне стоят одинаково (часы × доход), и
 * витрина теряет смысл: дешёвый монитор и серверная стойка за 3,6 млн каталога
 * сравниваются как равные. Логарифм по базовой цене каталога возвращает
 * разницу в 1–2.6×, не ломая правило «цена = N часов дохода».
 */
export function economyV2PriceWeight(basePrice: number): number {
  const base = Math.max(1, Number(basePrice) || 1);
  const weight = 1 + 0.25 * Math.log10(base / 20);
  return Math.max(0.6, Math.min(2.6, weight));
}

/** Нужна ли на этом уровне карточки новая (часовая) цена вместо каталога. */
export function economyV2UsesHourPrice(cardLevel: number): boolean {
  return Math.floor(Number(cardLevel) || 0) >= ECONOMY_V2_FREE_CARD_LEVELS;
}
