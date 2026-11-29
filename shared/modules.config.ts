/**
 * HACKER KOMBAT — CPU-риг модулей (v2.2, за флагом CPU_UPKEEP_V1).
 *
 * Идея: потолок CPU уже существует и виден игроку («CPU Charge»). Модуль, пока
 * он ВКЛЮЧЁН, резервирует часть этого потолка — значит нельзя держать всё
 * сразу, надо выбирать конфигурацию под задачу. Купленные модули не отбираются:
 * у игрока появляется переключатель, а не потеря.
 *
 * Три правила, которые держат механику честной:
 *   1. upkeep зависит от СИЛЫ модуля (цены), а не от его уровня — прокачка не
 *      должна отнимать слот у соседнего модуля;
 *   2. резерв не может занять больше CPU_RESERVE_SHARE потолка — последние 10%
 *      всегда свободны, иначе игра упиралась бы в «0 регена» без выхода;
 *   3. модули Комфорта — это и есть запас CPU (+50 к потолку за уровень), они
 *      работают всегда и не переключаются. Иначе потолок зависел бы от того,
 *      что сам же из него резервируется (циклическая задача).
 */

import { CARDS_CONFIG } from './cards.config';
import type { CardConfig, CardCategory } from './types';

/** Доля потолка CPU, которую модули могут занять. Остаток — на контракты и взломы. */
export const CPU_RESERVE_SHARE = 0.9;

/** Категория, которую нельзя выключить: она строит сам потолок. */
export const CPU_ALWAYS_ON_CATEGORY: CardCategory = 'comfort';

/**
 * Upkeep модуля в CPU: 10…500 по «силе» (цене) — ступенями, чтобы значение
 * читалось игроком без калькулятора.
 */
export function cardCpuUpkeep(card: CardConfig): number {
  const price = Number(card.basePrice) || 0;
  if (price < 100) return 10;
  if (price < 500) return 20;
  if (price < 2_000) return 35;
  if (price < 8_000) return 55;
  if (price < 30_000) return 80;
  if (price < 120_000) return 120;
  if (price < 500_000) return 180;
  if (price < 2_000_000) return 260;
  if (price < 8_000_000) return 360;
  return 500;
}

/** Переключается ли модуль (Комфорт — нет). */
export function isModuleTogglable(card: CardConfig): boolean {
  return card.category !== CPU_ALWAYS_ON_CATEGORY;
}

/** Upkeep по ключу модуля; неизвестный ключ ничего не стоит. */
export function moduleUpkeep(cardKey: string): number {
  const card = CARDS_CONFIG.find((c) => c.key === cardKey);
  return card ? cardCpuUpkeep(card) : 0;
}

/** Санитайзер: только купленные переключаемые ключи, без дублей и мусора. */
export function sanitizeCpuOff(cards: Record<string, number>, raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value !== 'string' || seen.has(value)) continue;
    const card = CARDS_CONFIG.find((c) => c.key === value);
    if (!card || !isModuleTogglable(card)) continue;
    if (Math.floor(Number(cards[value] ?? 0)) <= 0) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

export interface CpuModulePlan {
  /** Сколько CPU держат включённые модули. */
  reserved: number;
  /** Сколько CPU остаётся (потолок минус резерв). */
  free: number;
  /** Сколько CPU нужно включить следующий (самый дешёвый некупленный) модуль. */
  nextUpkeep: number;
  /** Ключи, которые считаются включёнными. */
  enabled: Set<string>;
  /** Ключи, которые считаются выключенными (переключателем или нехваткой CPU). */
  off: Set<string>;
  /** Потолок, который реально доступен под резерв (90% maxEnergy). */
  limit: number;
}

/**
 * Разрешение включённого набора. Функция детерминирована и живёт в shared:
 * сервер и клиент считают ОДНО и то же, иначе цифры на экране разъедутся.
 *
 * Порядок: Комфорт включается всегда (фиксированная плата), дальше переключаемые
 * модули — по возрастанию upkeep. Если потолок сжался (например, флаг включили
 * на сейве, где модулей уже много), самые дешёвые остаются включёнными, а
 * тяжёлые честно показываются выключенными — но остаются купленными.
 */
export function resolveCpuModules(
  cards: Record<string, number>,
  cpuOff: readonly string[] | undefined,
  maxEnergy: number
): CpuModulePlan {
  const cap = Math.max(0, Math.floor(Number(maxEnergy) || 0));
  const limit = Math.floor(cap * CPU_RESERVE_SHARE);
  const offRequested = new Set(cpuOff ?? []);
  const enabled = new Set<string>();
  const off = new Set<string>();

  const owned: { key: string; card: CardConfig; upkeep: number; togglable: boolean }[] = [];
  for (const card of CARDS_CONFIG) {
    const level = Math.floor(Number(cards[card.key] ?? 0));
    if (level <= 0) continue;
    owned.push({
      key: card.key,
      card,
      upkeep: cardCpuUpkeep(card),
      togglable: isModuleTogglable(card),
    });
  }

  let reserved = 0;
  // 1. Комфорт — всегда: он держит потолок, из которого берётся резерв.
  for (const item of owned) {
    if (item.togglable) continue;
    enabled.add(item.key);
    reserved += item.upkeep;
  }

  // 2. Переключаемые: сначала те, что игрок оставил включёнными, от дешёвых.
  const candidates = owned
    .filter((item) => item.togglable)
    .filter((item) => !offRequested.has(item.key))
    .sort((a, b) => a.upkeep - b.upkeep || a.key.localeCompare(b.key));
  for (const item of candidates) {
    if (reserved + item.upkeep <= limit) {
      enabled.add(item.key);
      reserved += item.upkeep;
    } else {
      off.add(item.key);
    }
  }
  for (const item of owned) {
    if (item.togglable && !enabled.has(item.key)) off.add(item.key);
  }

  // 3. «Сколько осталось до следующего модуля»: самый дешёвый некупленный.
  let nextUpkeep = 0;
  for (const card of CARDS_CONFIG) {
    const level = Math.floor(Number(cards[card.key] ?? 0));
    if (level > 0) continue;
    const upkeep = cardCpuUpkeep(card);
    if (nextUpkeep === 0 || upkeep < nextUpkeep) nextUpkeep = upkeep;
  }

  return {
    reserved,
    free: Math.max(0, cap - reserved),
    nextUpkeep,
    enabled,
    off,
    limit,
  };
}
