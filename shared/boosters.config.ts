import type { BoosterDefinition } from './types';

/**
 * HACKER KOMBAT — пакет D: «Три бустера дня» (магазин на экране «Задания»).
 * ----------------------------------------------------------------------------
 * Правила, согласованные с владельцем (таблица D):
 *   • ровно три бустера в сутки, цена по порядку покупки: 10 → 15 → 20 чипов;
 *   • каждый тип — один раз за игровые сутки;
 *   • эффекты ТОЛЬКО временные и не-доходные: реген CPU, Heat, доп. дроп.
 *     Ни одного процента к Data, тапам и контрактам — это правило пакета C
 *     действует и здесь;
 *   • бустеры не стакаются между собой, а процент регена складывается с Базой и
 *     энерго-напитком аддитивно и упирается в общий потолок ×2
 *     (MAX_TOTAL_ENERGY_REGEN_BONUS из shared/mechanics.ts).
 *
 * Файл — только данные. Покупку, списание чипов и выдачу эффекта делает сервер
 * (api/_lib/gameEngine.ts, handleBoosterPurchase): клиент не начисляет ничего.
 */

/** Цена по порядку покупки в игровые сутки: 1-й, 2-й, 3-й. */
export const BOOSTER_SLOT_PRICES = [10, 15, 20] as const;
/** Сколько покупок разрешено за сутки — по числу ценовых слотов. */
export const BOOSTER_DAILY_LIMIT = BOOSTER_SLOT_PRICES.length;

/** «Турбо-ядро»: +40% к скорости регена CPU на 20 минут. */
export const BOOSTER_TURBO_REGEN_PCT = 0.4;
export const BOOSTER_TURBO_DURATION_SEC = 1200;
/** «Крио-прогон»: −60 Heat сразу и 10 минут Heat-штраф поглощается. */
export const BOOSTER_CRYO_HEAT_RELIEF = 60;
export const BOOSTER_CRYO_SHIELD_SEC = 600;

export const BOOSTER_TURBO_KEY = 'turbo_core';
export const BOOSTER_CRYO_KEY = 'cryo_run';
export const BOOSTER_SECOND_ROLL_KEY = 'second_roll';

export const BOOSTERS_CONFIG: BoosterDefinition[] = [
  {
    key: BOOSTER_TURBO_KEY,
    name: 'Турбо-ядро',
    description: `+${Math.round(BOOSTER_TURBO_REGEN_PCT * 100)}% к скорости регена CPU на 20 минут. Не запас, а темп: чем дольше сессия, тем больше отдача.`,
    icon: '⚙️',
    accent: 'var(--ui-primary)',
    durationLabel: '20 мин',
    effect: { kind: 'regen', pctBoost: BOOSTER_TURBO_REGEN_PCT, durationSec: BOOSTER_TURBO_DURATION_SEC },
  },
  {
    key: BOOSTER_CRYO_KEY,
    name: 'Крио-прогон',
    description: `−${BOOSTER_CRYO_HEAT_RELIEF} Heat сразу и 10 минут патруль не замечает перегрев: штраф поглощается, Data не теряются.`,
    icon: '🧊',
    accent: 'var(--ui-secondary)',
    durationLabel: '10 мин',
    effect: { kind: 'heat', relief: BOOSTER_CRYO_HEAT_RELIEF, shieldSec: BOOSTER_CRYO_SHIELD_SEC },
  },
  {
    key: BOOSTER_SECOND_ROLL_KEY,
    name: 'Второй ролл',
    description: 'Следующий успешный взлом даст второй предмет сверх обычного дропа. Один раз: эффект сгорает вместе с взломом.',
    icon: '🎲',
    accent: 'var(--ui-magic)',
    durationLabel: 'до взлома',
    effect: { kind: 'second_roll', rolls: 1 },
  },
];

export const BOOSTERS_BY_KEY: Record<string, BoosterDefinition> = Object.fromEntries(
  BOOSTERS_CONFIG.map((booster) => [booster.key, booster])
);

export function getBoosterDefinition(key: string): BoosterDefinition | null {
  return BOOSTERS_BY_KEY[key] ?? null;
}

/**
 * Цена следующей покупки: 10 → 15 → 20 → null (лимит исчерпан).
 * Индекс — сколько покупок уже сделано в эти игровые сутки.
 */
export function boosterPriceForPurchase(purchasesToday: number): number | null {
  const index = Math.max(0, Math.floor(Number(purchasesToday) || 0));
  return BOOSTER_SLOT_PRICES[index] ?? null;
}

/** Всего чипов за все три покупки дня — для подписи «45 за всё». */
export function boosterDayTotalPrice(): number {
  return BOOSTER_SLOT_PRICES.reduce((sum, price) => sum + price, 0);
}
