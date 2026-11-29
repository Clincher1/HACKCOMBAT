/**
 * HACKER KOMBAT — телеметрия недельной доски (v2.1).
 *
 * Задача одна: к понедельнику видеть воронку «открыл доску → забрал цель → что
 * получил / почему отказали» ОДНОЙ линией, без правок экономики. Имена событий
 * описаны на сервере в api/_lib/worldEvents.ts (WEEKLY_CLIENT_EVENTS); запись
 * идёт обычным путём client_events, отдельной миграции нет.
 *
 * Правила, которые нельзя нарушать при правках:
 *   • аналитика никогда не ломает игру — все вызовы «выстрелил и забыл»,
 *     исключения глушатся, никаких await в UI-пути;
 *   • открытие доски пишется один раз за сессию И за неделю (sessionStorage
 *     плюс in-memory набор): перезагрузка вкладки не надувает покрытие;
 *   • SQL-функция insert_client_event() держит общий антифлуд 5 c на любое
 *     неворовочное событие, а миграции больше нет — поэтому клиент сам разводит
 *     свои события по времени (WEEKLY_EVENT_GAP_MS) через небольшую задержку.
 *     Для «view → сразу Забрать» это единственный способ не потерять claim.
 *   • meta — только примитивы, ≤20 ключей, строка ≤300 (лимиты сервера).
 */

import {
  getGameWeekKey,
  getWeeklyGoalReward,
  weeklyClaimErrorCode,
  weeklyGoalCode,
  weeklyGoalCodeByIndex,
  weeklyGoalTierIndex,
  WEEKLY_GOAL_POOL,
} from '../../shared/weeklyGoals.config';
import type { WeeklyGoalState } from '../../shared/types';
import { msSinceLastTrackedEvent, track } from './analytics';

/** Зазор между своими событиями: серверный антифлуд 5 c + 200 мс запаса. */
export const WEEKLY_EVENT_GAP_MS = 5_200;

/** Ключ «доска этой недели уже показана» в sessionStorage. */
const VIEW_STORAGE_PREFIX = 'hk.weekly.board_view';

/** Уже отправленные view этой сессии: ключ = неделя. */
const viewSentInSession = new Set<string>();

/** Момент, раньше которого нельзя отправлять следующее недельное событие. */
let nextSlotAt = 0;

/** Мета события: только примитивы, как требует sanitizeMeta на клиенте и сервере. */
export type WeeklyTelemetryMeta = Record<string, string | number>;

function safeSessionStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.sessionStorage ?? null;
  } catch {
    // Приватный режим / запрещённый storage — просто теряем дедупликацию.
    return null;
  }
}

/** Ключ дедупликации открытия доски на конкретную неделю. */
export function weeklyBoardViewKey(week: string): string {
  return `${VIEW_STORAGE_PREFIX}:${week}`;
}

function viewAlreadySent(week: string): boolean {
  const key = weeklyBoardViewKey(week);
  if (viewSentInSession.has(key)) return true;
  const store = safeSessionStorage();
  if (!store) return false;
  try {
    return store.getItem(key) === '1';
  } catch {
    return false;
  }
}

function rememberView(week: string): void {
  const key = weeklyBoardViewKey(week);
  viewSentInSession.add(key);
  const store = safeSessionStorage();
  if (!store) return;
  try {
    store.setItem(key, '1');
  } catch {
    // Квота/приватный режим: остаётся только in-memory защита.
  }
}

/** Тир доски человеческим номером (1..3) — так же, как «Тир II» в интерфейсе. */
export function weeklyBoardTier(level: number): 1 | 2 | 3 {
  return (weeklyGoalTierIndex(level) + 1) as 1 | 2 | 3;
}

/**
 * Meta открытия доски. Чистая функция: её проверяет QA и её же использует
 * компонент, поэтому «странные» входные данные не должны давать мусор.
 */
export function buildWeeklyBoardViewMeta(input: {
  week: string;
  level: number;
  goals: readonly WeeklyGoalState[];
  done: number;
}): WeeklyTelemetryMeta {
  const goals = Array.isArray(input.goals) ? input.goals : [];
  const ready = goals.filter((goal) => !goal.claimed && goal.progress >= goal.target).length;
  const claimed = goals.filter((goal) => goal.claimed).length;
  return {
    week: input.week,
    tier: weeklyBoardTier(input.level),
    level: Math.max(1, Math.floor(Number(input.level) || 1)),
    goals: goals.length,
    ready,
    claimed,
    done: Math.max(0, Math.floor(Number(input.done) || 0)),
    codes: goals.map((goal) => weeklyGoalCode(goal.key)).join(','),
  };
}

/** Meta успешного сбора: код цели + что реально начислено + счётчик трофея. */
export function buildWeeklyGoalClaimedMeta(input: {
  goalIndex: number;
  week: string;
  level: number;
  done: number;
  chips: number;
  crypto: number;
}): WeeklyTelemetryMeta {
  return {
    goal: weeklyGoalCodeByIndex(input.goalIndex),
    week: input.week,
    tier: weeklyBoardTier(input.level),
    chips: Math.max(0, Math.floor(Number(input.chips) || 0)),
    crypto: Math.max(0, Math.floor(Number(input.crypto) || 0)),
    done: Math.max(0, Math.floor(Number(input.done) || 0)),
  };
}

/** Meta отказа: код цели + код причины (NOT_READY / ALREADY_CLAIMED / …). */
export function buildWeeklyGoalClaimFailedMeta(input: {
  goalIndex: number;
  week: string;
  message: unknown;
}): WeeklyTelemetryMeta {
  return {
    goal: weeklyGoalCodeByIndex(input.goalIndex),
    week: input.week,
    reason: weeklyClaimErrorCode(input.message),
  };
}

/**
 * Отправка с разведением по времени. Планировщик один: следующему событию
 * назначается слот не раньше `nextSlotAt`, поэтому два события подряд уходят
 * с гарантированным зазором и не съедают друг друга антифлудом БД.
 */
function emitWeekly(event: string, meta: WeeklyTelemetryMeta): void {
  const now = Date.now();
  const sinceLast = msSinceLastTrackedEvent();
  const earliestByLastEvent = Number.isFinite(sinceLast) ? now + Math.max(0, WEEKLY_EVENT_GAP_MS - sinceLast) : now;
  const due = Math.max(now, nextSlotAt, earliestByLastEvent);
  nextSlotAt = due + WEEKLY_EVENT_GAP_MS;

  if (due <= now) {
    track(event, meta);
    return;
  }
  if (typeof window === 'undefined' || typeof window.setTimeout !== 'function') return;
  window.setTimeout(() => {
    nextSlotAt = Math.max(nextSlotAt, Date.now());
    track(event, meta);
  }, due - now);
}

/** «Открыл недельную доску» — один раз за сессию на каждую неделю. */
export function markWeeklyBoardView(input: {
  week?: string;
  level: number;
  goals: readonly WeeklyGoalState[];
  done: number;
}): void {
  try {
    if (typeof window === 'undefined') return;
    const week = typeof input.week === 'string' && input.week.length > 0 ? input.week : getGameWeekKey();
    if (viewAlreadySent(week)) return;
    rememberView(week);
    emitWeekly('weekly_board_view', buildWeeklyBoardViewMeta({ ...input, week }));
  } catch {
    // Телеметрия не имеет права влиять на экран.
  }
}

/**
 * Успешный сбор. Вызывается ТОЛЬКО после ответа сервера (onSuccess в
 * GameContext), поэтому «claimed» в отчёте означает реально начисленную награду.
 */
export function markWeeklyGoalClaimed(input: {
  goalIndex: number;
  week?: string;
  level: number;
  done: number;
}): void {
  try {
    const key = WEEKLY_GOAL_POOL[Math.floor(Number(input.goalIndex))];
    const reward = key ? getWeeklyGoalReward(key) : { chips: 0, crypto: 0 };
    emitWeekly(
      'weekly_goal_claimed',
      buildWeeklyGoalClaimedMeta({
        goalIndex: input.goalIndex,
        week: typeof input.week === 'string' && input.week.length > 0 ? input.week : getGameWeekKey(),
        level: input.level,
        done: input.done,
        chips: reward.chips,
        crypto: reward.crypto,
      })
    );
  } catch {
    // см. выше
  }
}

/** Отказ claim_weekly_goal: тот же код цели + код причины из текста ошибки. */
export function markWeeklyGoalClaimFailed(input: {
  goalIndex: number;
  week?: string;
  error: unknown;
}): void {
  try {
    const message =
      input.error instanceof Error ? input.error.message : typeof input.error === 'string' ? input.error : '';
    emitWeekly(
      'weekly_goal_claim_failed',
      buildWeeklyGoalClaimFailedMeta({
        goalIndex: input.goalIndex,
        week: typeof input.week === 'string' && input.week.length > 0 ? input.week : getGameWeekKey(),
        message,
      })
    );
  } catch {
    // см. выше
  }
}

/** Только для QA/отладки: сброс внутренних слотов (в игре не вызывается). */
export function resetWeeklyTelemetryForTests(): void {
  viewSentInSession.clear();
  nextSlotAt = 0;
}
