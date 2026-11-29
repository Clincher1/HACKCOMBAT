/**
 * HACKER KOMBAT — воронка мира «День хакера» (v5.5).
 *
 * Зачем отдельный модуль: api/_lib/clientEvents.ts — замороженный контракт
 * воронки v5.3 (он проверяется своим QA и не должен меняться под новые фичи).
 * Шаги мира добавляются здесь и подключаются в api/_routes/track.ts, а сама
 * запись по-прежнему идёт через insertClientEvent() в public.client_events.
 *
 * Дедупликация: первый шаг пишется один раз за жизнь аккаунта — уникальный
 * частичный индекс uq_client_events_funnel_once, который расширяет миграция
 * 020_first_move.sql (ALTER ... WHERE event IN (... 'first_move')).
 */

/** Шаги воронки, которые появились вместе с миром. */
export const WORLD_FUNNEL_EVENTS = ['first_move'] as const;

export type WorldFunnelEventName = (typeof WORLD_FUNNEL_EVENTS)[number];

const WORLD_FUNNEL_SET: ReadonlySet<string> = new Set<string>([...WORLD_FUNNEL_EVENTS]);

/** Является ли событие шагом воронки мира. */
export function isWorldFunnelEvent(event: string): boolean {
  return WORLD_FUNNEL_SET.has(event);
}

/**
 * Шаги воронки не режутся пятисекундным антифлудом: они и так пишутся один раз
 * за жизнь аккаунта. Список обязан совпадать с массивом v_funnel в SQL-функции
 * insert_client_event() — иначе первый же шаг после app_opened словит 'throttled'.
 */
export function isWorldFunnelStepUnthrottled(event: string): boolean {
  return isWorldFunnelEvent(event);
}

// ============================================================================
// v5.6 — СОБЫТИЯ РЕФЕРАЛКИ
// ----------------------------------------------------------------------------
// referral_first_session: приглашённый впервые реально играет (закрыл
// онбординг и сделал первый шаг). Это не шаг воронки, поэтому дедупликации
// индекса нет: событие идёт обычным путём client_events и режется штатным
// пятисекундным антифлудом insert_client_event() — ровно как остальные
// неворовочные события. Отдельная миграция НЕ нужна: SQL-функция принимает
// любое имя события длиной 1..64 символа.
// ============================================================================

export const REFERRAL_CLIENT_EVENTS = ['referral_first_session'] as const;

export type ReferralClientEventName = (typeof REFERRAL_CLIENT_EVENTS)[number];

const REFERRAL_CLIENT_SET: ReadonlySet<string> = new Set<string>([...REFERRAL_CLIENT_EVENTS]);

/** Является ли событие клиентским событием рефералки (v5.6). */
export function isReferralClientEvent(event: string): boolean {
  return REFERRAL_CLIENT_SET.has(event);
}

// ============================================================================
// v2.1 — ТЕЛЕМЕТРИЯ НЕДЕЛЬНОЙ ДОСКИ
// ----------------------------------------------------------------------------
// Три события воронки недели (без единой правки экономики):
//   weekly_board_view        — игрок открыл секцию «Недельные» (первый раз за
//                              сессию, ключ недели уже пришёл с сервера);
//   weekly_goal_claimed      — награда реально получена (сервер ответил 200),
//                              в meta — код цели W1/W2/W3;
//   weekly_goal_claim_failed — отказ RPC, в meta — тот же код цели и код
//                              отказа (NOT_READY / ALREADY_CLAIMED / …).
// Список отдельный: контракт воронки v5.3 (clientEvents.ts) не меняется.
//
// Миграция НЕ нужна: имена идут обычным путём client_events, SQL-функция
// insert_client_event() принимает любое имя 1..64. Антифлуд там общий (5 c на
// ЛЮБОЕ неворовочное событие), поэтому клиент сам разводит эти события по
// времени — см. src/lib/weeklyTelemetry.ts (зазор WEEKLY_EVENT_GAP_MS).
// ============================================================================

export const WEEKLY_CLIENT_EVENTS = [
  'weekly_board_view',
  'weekly_goal_claimed',
  'weekly_goal_claim_failed',
] as const;

export type WeeklyClientEventName = (typeof WEEKLY_CLIENT_EVENTS)[number];

const WEEKLY_CLIENT_SET: ReadonlySet<string> = new Set<string>([...WEEKLY_CLIENT_EVENTS]);

/** Является ли событие клиентской телеметрией недельной доски (v2.1). */
export function isWeeklyClientEvent(event: string): boolean {
  return WEEKLY_CLIENT_SET.has(event);
}
