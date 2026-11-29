import { CalendarRange, Crosshair, FileText, Repeat, Target, Trophy } from 'lucide-react';
import React from 'react';
import {
  WEEKLY_GOALS_PER_WEEK,
  WEEKLY_TROPHY_GOALS,
  describeWeeklyGoal,
  getGameWeekBoundsMs,
  getWeeklyGoalDefinition,
  getWeeklyGoalReward,
  weeklyGoalsTotalReward,
} from '../../shared/weeklyGoals.config';
import type { WeeklyGoalKey, WeeklyGoalState } from '../../shared/types';
import { useGame } from '../context/GameContext';
import { formatCountdown } from '../lib/format';
import { markWeeklyBoardView } from '../lib/weeklyTelemetry';

/**
 * «Недельные» (v2.0, пакет E) на экране «Задания», ниже «Магазина дня».
 *
 * Три карточки того же типа, что цели дня, но своя петля:
 *   • доска фиксированная: объём взломов, объём контрактов и «серия» дней;
 *   • прогресс и таргет приходят готовыми с сервера — компонент ничего не
 *     досчитывает, «оптимистичного» прогресса здесь нет by design;
 *   • награда только Чипы и Crypto (никаких доходных множителей); предмет за
 *     полный сбор недели решает сервер и показывает уже фактом;
 *   • трофей — накопительный счётчик недельных заданий: он НЕ обнуляется со
 *     сменой недели, поэтому «7/10» может стоять при пустой доске понедельника.
 *
 * Экран заданий — ленивый чанк, цвета только из токенов темы (index.css).
 */

const GOAL_ICONS: Record<WeeklyGoalKey, React.ComponentType<{ className?: string }>> = {
  hacks: Crosshair,
  contracts: FileText,
  active_days: Repeat,
};

/** Живой таймер до сброса недели: перерисовывает только себя. */
const WeekResetNote: React.FC = () => {
  const { nowMs } = useGame();
  const { end } = getGameWeekBoundsMs(nowMs);
  const seconds = Math.max(0, (end - nowMs) / 1000);
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ui-text-muted)]">
      Новая неделя через{' '}
      <strong className="font-num font-bold text-slate-300" data-qa="weekly-reset">
        {formatCountdown(seconds)}
      </strong>
    </span>
  );
};

const TrophyNote: React.FC<{ done: number }> = ({ done }) => {
  const capped = Math.max(0, Math.min(WEEKLY_TROPHY_GOALS, Math.floor(done)));
  const ratio = Math.min(1, capped / WEEKLY_TROPHY_GOALS);
  const complete = capped >= WEEKLY_TROPHY_GOALS;
  return (
    <div
      data-qa="weekly-trophy"
      data-status={complete ? 'complete' : 'in-progress'}
      className="flex items-center gap-2 rounded-xl border border-slate-700/60 bg-[var(--ui-panel-deep)]/40 px-3 py-2"
    >
      <span
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${
          complete
            ? 'bg-[rgba(var(--ui-success-rgb),0.18)] text-[var(--ui-success)]'
            : 'bg-[rgba(var(--ui-secondary-rgb),0.14)] text-[var(--ui-secondary)]'
        }`}
      >
        <Trophy className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold leading-snug text-white">
          {complete ? 'Трофей в коллекции: крипто-чип' : 'Трофей: крипто-чип'}
        </p>
        <div className="mt-1 flex items-center gap-2">
          <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--ui-track)]">
            <div
              className={`h-full w-full origin-left rounded-full ${
                complete ? 'bg-[var(--ui-success)]' : 'bg-[var(--ui-secondary)]'
              }`}
              style={{ transform: `scaleX(${ratio})`, transition: 'transform 200ms ease-out' }}
            />
          </div>
          <span className="shrink-0 font-num text-[11px] font-bold tabular-nums text-slate-300">
            {capped}/{WEEKLY_TROPHY_GOALS}
          </span>
        </div>
      </div>
    </div>
  );
};

const WeeklyGoalCard = React.memo(function WeeklyGoalCard({
  goal,
  index,
  pending,
  onClaim,
}: {
  goal: WeeklyGoalState;
  index: number;
  pending: boolean;
  onClaim: (index: number) => void;
}) {
  const definition = getWeeklyGoalDefinition(goal.key);
  const Icon = GOAL_ICONS[goal.key] ?? Target;
  const reward = getWeeklyGoalReward(goal.key);
  const ready = goal.progress >= goal.target;
  const claimed = goal.claimed;
  const ratio = goal.target > 0 ? Math.min(1, Math.max(0, goal.progress / goal.target)) : 0;

  const cardTone = claimed
    ? 'border-emerald-400/25 bg-emerald-950/15'
    : ready
      ? 'border-[rgba(var(--ui-success-rgb),0.6)] bg-[rgba(var(--ui-success-rgb),0.08)]'
      : goal.progress > 0
        ? 'border-[rgba(var(--ui-primary-rgb),0.4)] bg-[var(--ui-panel-deep)]/55'
        : 'border-slate-700/70 bg-[var(--ui-panel-deep)]/45';

  return (
    <article
      data-qa={`weekly-goal-${goal.key}`}
      data-status={claimed ? 'closed' : ready ? 'ready' : goal.progress > 0 ? 'active' : 'available'}
      className={`rounded-xl border p-3 transition-[border-color,background-color] duration-150 ${cardTone}`}
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[rgba(var(--ui-secondary-rgb),0.14)] text-[var(--ui-secondary)]">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-[13px] font-bold leading-snug text-white">
              {definition?.title ?? goal.key}
            </h3>
            <span className="shrink-0 rounded-md bg-[rgba(var(--ui-secondary-rgb),0.14)] px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-[var(--ui-secondary)]">
              +{reward.chips} Чип · +{reward.crypto} Cr
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
            {describeWeeklyGoal(goal.key, goal.target)}
          </p>
          {definition?.hint ? (
            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ui-text-muted)]">
              {definition.hint}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--ui-track)]">
          <div
            className={`h-full w-full origin-left rounded-full ${
              claimed || ready ? 'bg-[var(--ui-success)]' : 'bg-[var(--ui-primary)]'
            }`}
            style={{ transform: `scaleX(${claimed ? 1 : ratio})`, transition: 'transform 200ms ease-out' }}
          />
        </div>
        <span className="shrink-0 font-num text-[11px] font-bold tabular-nums text-slate-300">
          {goal.progress.toLocaleString('ru-RU')}/{goal.target.toLocaleString('ru-RU')}
        </span>
      </div>

      {/* Серия показывает, какие именно дни уже закрыты: это и есть «7/10»-логика
          внутри недели, без отдельного графика. */}
      {goal.key === 'active_days' && (goal.days?.length ?? 0) > 0 ? (
        <p className="mt-1 text-[11px] font-bold text-[var(--ui-text-muted)]">
          Дни: {(goal.days ?? []).map((day) => day.slice(8)).join(' · ')}
        </p>
      ) : null}

      <div className="mt-2 flex items-center justify-between gap-2">
        <span
          className={`inline-flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
            claimed
              ? 'bg-emerald-500/12 text-emerald-300'
              : ready
                ? 'bg-[rgba(var(--ui-success-rgb),0.18)] text-[var(--ui-success)]'
                : 'bg-slate-800/70 text-slate-400'
          }`}
        >
          <span className="truncate">
            {claimed ? 'Получено' : pending ? 'Забираем…' : ready ? 'Готово к сбору' : 'До конца недели'}
          </span>
        </span>

        <button
          type="button"
          data-qa={`weekly-goal-claim-${goal.key}`}
          disabled={!ready || claimed || pending}
          aria-disabled={!ready || claimed || pending}
          aria-label={`Забрать награду: ${definition?.title ?? goal.key}`}
          onClick={() => onClaim(index)}
          className={`inline-flex min-h-[44px] min-w-[92px] items-center justify-center gap-1 rounded-lg px-3 text-[11px] font-extrabold transition-transform duration-150 ${
            ready && !claimed && !pending
              ? 'bg-[var(--ui-success)] text-[var(--ui-on-primary)] active:scale-[0.97] cursor-pointer'
              : claimed
                ? 'bg-emerald-950/40 text-emerald-300'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
          }`}
        >
          {claimed ? 'Получено' : ready ? 'Забрать' : `${Math.round(ratio * 100)}%`}
        </button>
      </div>
    </article>
  );
});

export const WeeklyGoalsSection: React.FC = () => {
  const { player, pendingClaims, claimWeeklyGoal } = useGame();
  const state = player?.stats.weeklyGoals;
  const goals = state?.goals ?? [];
  const claimed = goals.filter((goal) => goal.claimed).length;
  const done = player?.stats.weeklyGoalsDone ?? 0;
  const total = weeklyGoalsTotalReward();
  const weekKey = state?.weekKey;

  /**
   * v2.1: «открыл недельную доску». Секция живёт прямо на экране «Задания», так
   * что монтирование = открытие. Пишем только когда доска реально пришла с
   * сервера (иначе покрытие врало бы), один раз за неделю — дедупликация внутри
   * markWeeklyBoardView (ref + sessionStorage).
   */
  const viewReportedRef = React.useRef(false);
  React.useEffect(() => {
    if (viewReportedRef.current) return;
    if (!player || goals.length === 0) return;
    viewReportedRef.current = true;
    markWeeklyBoardView({
      week: weekKey,
      level: player.derived.level,
      goals,
      done: player.stats.weeklyGoalsDone ?? 0,
    });
  }, [player, goals, weekKey]);

  return (
    <section aria-label="Недельные задания" data-qa="weekly-goals" className="space-y-2">
      <header className="flex items-start gap-2.5 px-0.5">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgba(var(--ui-secondary-rgb),0.14)] text-[var(--ui-secondary)]">
          <CalendarRange className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-[16px] font-extrabold text-white">Недельные</h2>
            {goals.length > 0 && (
              <span className="shrink-0 rounded-md bg-[var(--ui-panel-deep)] px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-slate-300">
                {claimed}/{WEEKLY_GOALS_PER_WEEK}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ui-text-muted)]">
            Три цели на неделю: {total.chips} Чипов и {total.crypto} Crypto за все, плюс предмет за
            полный сбор. Сброс в понедельник, недоделанное не переносится.
          </p>
        </div>
      </header>

      <TrophyNote done={done} />

      {goals.length === 0 ? (
        <div className="rounded-xl border border-slate-700/60 bg-[var(--ui-panel-deep)]/40 px-3 py-3">
          <p className="text-[11px] leading-relaxed text-slate-400">
            Недельная доска ещё не пришла с сервера — она появится при следующей синхронизации.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {goals.map((goal, index) => (
            <WeeklyGoalCard
              key={goal.key}
              goal={goal}
              index={index}
              pending={pendingClaims.has(`weekly-goal:${index}`)}
              onClaim={claimWeeklyGoal}
            />
          ))}
        </div>
      )}

      {goals.length > 0 && (
        <div className="flex justify-end pr-0.5">
          <WeekResetNote />
        </div>
      )}
    </section>
  );
};
