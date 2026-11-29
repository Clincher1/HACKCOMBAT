import type { FlatBonusTotals, FlatBonusesState } from './types';

/**
 * HACKER KOMBAT — пакет F: «Тиры и прогрессия на flat-бонусах».
 * ----------------------------------------------------------------------------
 * Правило владельца: НИ ОДНОГО процента. Всё, что даёт этот пакет, — абсолютные
 * прибавки, которые складываются с доходом, запасом CPU и силой тапа:
 *
 *   • доход Data/час  — плюс константа, а не множитель;
 *   • макс. CPU       — плюс запас, а не скорость регена (это разные величины);
 *   • сила тапа       — плюс абсолют, а не процент ко множителю.
 *
 * Отсюда два следствия, которые не «баг», а свойство flat-прогрессии:
 *   1) доля бонуса в доходе падает по мере роста карточек (на Тире II это ~1.1 %,
 *      на Тире IV — меньше процента);
 *   2) тап-надбавка рубежей (+1.2 к 60-му уровню) на позднем тапе статистически
 *      не заметна. Это согласовано: «чинить» не нужно.
 *
 * ПОЧЕМУ КОНСТАНТЫ, А НЕ РАСЧЁТ ОТ CARD_TIERS:
 * `cards.config` → `pricing.config` → `mechanics`, а `mechanics` обязан читать
 * этот файл (иначе derived не узнает о бонусах). Расчёт здесь из CARD_TIERS дал
 * бы цикл импортов, поэтому значения зафиксированы явно, а QA-сьют
 * `flat-bonuses.mjs` сверяет их с формулой `dataCost / 48 ч` из CARD_TIERS.
 *
 * Хранение: `stats.flatBonuses` (белый список normalizeStats) — журнал выдачи:
 * какие тиры и какие уровневые рубежи уже начислены. Откатов нет, повторный
 * синк ничего не дублирует.
 */

/** Версия формата журнала. Меняется только вместе с миграцией данных в stats. */
export const FLAT_BONUSES_VERSION = 1;

/**
 * Единая формула тирового бонуса: `dataCost / 48 ч`.
 * Окупаемость ровно двое суток по Data — по построению, проценты не подгоняем.
 */
export const FLAT_TIER_PAYBACK_HOURS = 48;

export interface TierFlatBonus {
  tier: number;
  dataPerHour: number;
  maxEnergy: number;
}

/**
 * Бандл за открытие тира (один раз, навсегда).
 *
 *   Тир II  — 120 000 / 48 = 2 500 Data/ч,  +200 CPU
 *   Тир III — 1 500 000 / 48 = 31 250 Data/ч, +500 CPU
 *   Тир IV  — 12 000 000 / 48 = 250 000 Data/ч, +1 000 CPU
 *
 * Тир I бонуса не имеет: он и так открыт с первого уровня, и «награда за
 * открытие» без открытия — просто подарок, который ломает payback формулы.
 */
export const TIER_FLAT_BONUSES: TierFlatBonus[] = [
  { tier: 2, dataPerHour: 2_500, maxEnergy: 200 },
  { tier: 3, dataPerHour: 31_250, maxEnergy: 500 },
  { tier: 4, dataPerHour: 250_000, maxEnergy: 1_000 },
];

/** Рубежи прогрессии: каждый 5-й уровень даёт запас CPU. */
export const FLAT_LEVEL_CPU_STEP = 5;
export const FLAT_LEVEL_CPU_AMOUNT = 50;
/** Каждый 10-й уровень даёт абсолют к силе тапа. */
export const FLAT_LEVEL_TAP_STEP = 10;
export const FLAT_LEVEL_TAP_AMOUNT = 0.2;
/** Дальше 60-го уровня рубежей нет: там заканчиваются уровни карточек. */
export const FLAT_LEVEL_MAX = 60;

/** Все рубежи уровней: 5, 10, …, 60. Суммарно +600 CPU и +1.2 к тапу. */
export function flatLevelMilestones(): number[] {
  const out: number[] = [];
  for (let level = FLAT_LEVEL_CPU_STEP; level <= FLAT_LEVEL_MAX; level += FLAT_LEVEL_CPU_STEP) {
    out.push(level);
  }
  return out;
}

export const FLAT_LEVEL_MILESTONES: number[] = flatLevelMilestones();

export function getTierFlatBonus(tier: unknown): TierFlatBonus | null {
  const safe = Math.floor(Number(tier) || 0);
  return TIER_FLAT_BONUSES.find((bonus) => bonus.tier === safe) ?? null;
}

/** Пустой журнал: новый игрок и старый сейв без поля читаются одинаково. */
export function emptyFlatBonuses(): FlatBonusesState {
  return { version: FLAT_BONUSES_VERSION, tiers: [], levels: [] };
}

/**
 * Чтение журнала из jsonb. Ничего не «додумывает»: известные тиры, известные
 * рубежи, без дублей и без мусора. Старый сейв без поля — undefined, чтобы
 * `normalizeStats` мог решить сам (и чтобы UI отличал «нет поля» от «пусто»).
 */
export function sanitizeFlatBonuses(raw: unknown): FlatBonusesState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as { tiers?: unknown; levels?: unknown };
  const allowedTiers = new Set(TIER_FLAT_BONUSES.map((bonus) => bonus.tier));
  const allowedLevels = new Set(FLAT_LEVEL_MILESTONES);
  const pick = (value: unknown, allowed: Set<number>): number[] => {
    if (!Array.isArray(value)) return [];
    const out = value
      .map((entry) => Math.floor(Number(entry)))
      .filter((entry) => Number.isFinite(entry) && allowed.has(entry));
    return Array.from(new Set(out)).sort((a, b) => a - b);
  };
  return {
    version: FLAT_BONUSES_VERSION,
    tiers: pick(src.tiers, allowedTiers),
    levels: pick(src.levels, allowedLevels),
  };
}

/**
 * Сумма выданных бонусов. Именно она уходит в computeDerivedStats — ни один
 * множитель по пути не применяется.
 */
export function flatBonusTotals(state: FlatBonusesState | undefined): FlatBonusTotals {
  const totals: FlatBonusTotals = { dataPerHour: 0, maxEnergy: 0, clickPower: 0 };
  if (!state) return totals;
  for (const tier of state.tiers) {
    const bonus = getTierFlatBonus(tier);
    if (!bonus) continue;
    totals.dataPerHour += bonus.dataPerHour;
    totals.maxEnergy += bonus.maxEnergy;
  }
  for (const level of state.levels) {
    totals.maxEnergy += FLAT_LEVEL_CPU_AMOUNT;
    if (level % FLAT_LEVEL_TAP_STEP === 0) totals.clickPower += FLAT_LEVEL_TAP_AMOUNT;
  }
  totals.clickPower = Math.round(totals.clickPower * 10) / 10;
  return totals;
}

/**
 * Что положено по факту прогресса, но ещё не выдано. Идемпотентность здесь
 * структурная: функция возвращает только разницу «положено − выдано», поэтому
 * повторный вызов на неизменном прогрессе даёт пустые списки.
 */
export function pendingFlatBonusGrants(
  state: FlatBonusesState | undefined,
  progress: { cardTier: number; level: number }
): { tiers: number[]; levels: number[] } {
  const granted = state ?? emptyFlatBonuses();
  const tier = Math.max(1, Math.min(4, Math.floor(Number(progress.cardTier) || 1)));
  const level = Math.max(1, Math.floor(Number(progress.level) || 1));
  return {
    tiers: TIER_FLAT_BONUSES.filter((bonus) => bonus.tier <= tier && !granted.tiers.includes(bonus.tier)).map(
      (bonus) => bonus.tier
    ),
    levels: FLAT_LEVEL_MILESTONES.filter((milestone) => milestone <= level && !granted.levels.includes(milestone)),
  };
}

/** Новый журнал после выдачи. Отката нет: выданное только добавляется. */
export function grantFlatBonuses(
  state: FlatBonusesState | undefined,
  grants: { tiers: number[]; levels: number[] }
): FlatBonusesState {
  const base = state ?? emptyFlatBonuses();
  return {
    version: FLAT_BONUSES_VERSION,
    tiers: Array.from(new Set([...base.tiers, ...grants.tiers])).sort((a, b) => a - b),
    levels: Array.from(new Set([...base.levels, ...grants.levels])).sort((a, b) => a - b),
  };
}

/** Ближайший ещё не выданный рубеж уровня — для строки в профиле. */
export function nextFlatLevelMilestone(state: FlatBonusesState | undefined): number | null {
  const granted = new Set(state?.levels ?? []);
  return FLAT_LEVEL_MILESTONES.find((milestone) => !granted.has(milestone)) ?? null;
}

/** Подпись тирового бандла для карточки тира: «+2 500 Data/ч · +200 CPU». */
export function describeTierFlatBonus(tier: unknown): string | null {
  const bonus = getTierFlatBonus(tier);
  if (!bonus) return null;
  return `+${bonus.dataPerHour.toLocaleString('ru-RU')} Data/ч · +${bonus.maxEnergy.toLocaleString('ru-RU')} CPU`;
}
