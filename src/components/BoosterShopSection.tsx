import { Coins, ShieldCheck, Sparkles } from 'lucide-react';
import React, { useCallback, useState } from 'react';
import {
  BOOSTER_DAILY_LIMIT,
  BOOSTERS_CONFIG,
  boosterDayTotalPrice,
  boosterPriceForPurchase,
} from '../../shared/boosters.config';
import type { ApiSyncResponse } from '../../shared/types';
import { useGame } from '../context/GameContext';
import { apiRequest } from '../lib/api';
import { formatCountdown } from '../lib/format';

/**
 * «Магазин дня» (v1.9, пакет D) — секция на экране «Задания», сразу под целями.
 *
 * Что здесь и чего нет:
 *   • ровно три карточки — по одной на бустер, один визуальный язык с остальными
 *     заданиями (без вкладок, без отдельного экрана, без плитки на столе);
 *   • цена приходит с сервера вместе со стейтом: клиент показывает слот
 *     (`purchases` = сколько уже куплено), но НЕ решает, сколько списать;
 *   • кнопка гаснет, когда тип уже куплен, лимит 3 выбран или чипов не хватает —
 *     но окончательное слово всё равно за сервером (он вернёт ошибку);
 *   • эффекты временные: таймер считаем от серверных ISO-полей stats
 *     (`turboRegenUntil`, `heatShieldUntil`), а не от локального клика.
 *
 * Только токены темы (index.css), без hex: секция живёт в ленивом чанке
 * «Задания», поэтому на стартовый payload не влияет.
 */

const BOOSTER_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  turbo_core: Sparkles,
  cryo_run: ShieldCheck,
  second_roll: Coins,
};

export const BoosterShopSection: React.FC = () => {
  const { player, nowMs, syncFromServer, pushClientAlert } = useGame();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const day = player?.stats.boostersToday ?? null;
  const purchases = Math.max(0, Math.min(BOOSTER_DAILY_LIMIT, day?.purchases ?? 0));
  const boughtKeys = day?.byKey ?? {};
  const nextPrice = boosterPriceForPurchase(purchases);
  const chips = Math.max(0, Math.floor(player?.chips ?? 0));
  const limitReached = purchases >= BOOSTER_DAILY_LIMIT;

  const turboLeftMs = Math.max(0, Date.parse(String(player?.stats.turboRegenUntil ?? '')) - nowMs);
  const shieldLeftMs = Math.max(0, Date.parse(String(player?.stats.heatShieldUntil ?? '')) - nowMs);

  const buy = useCallback(
    async (boosterKey: string) => {
      if (busyKey) return;
      setBusyKey(boosterKey);
      try {
        // Цену и лимиты считает сервер; клиент только просит и берёт стейт.
        const res = await apiRequest<ApiSyncResponse>('/api/boosters', 'POST', { action: 'buy', boosterKey });
        syncFromServer(res);
      } catch (err) {
        pushClientAlert({
          type: 'warning',
          title: 'Бустер не куплен',
          message: err instanceof Error ? err.message : 'Ошибка запроса',
        });
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, syncFromServer, pushClientAlert]
  );

  return (
    <section aria-label="Магазин дня" data-qa="booster-shop" className="space-y-2">
      <header className="flex items-start gap-2.5 px-0.5">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[rgba(var(--ui-secondary-rgb),0.14)] text-[var(--ui-secondary)]">
          <Coins className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[13px] font-extrabold text-white">Магазин дня</h2>
            <span
              data-qa="booster-shop-count"
              className="shrink-0 rounded-md bg-[rgba(var(--ui-secondary-rgb),0.16)] px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-[var(--ui-secondary)]"
            >
              {purchases}/{BOOSTER_DAILY_LIMIT}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ui-text-muted)]">
            Три бустера в сутки за Чипы: 10 → 15 → 20. Всего {boosterDayTotalPrice()} Чипов за день, каждый тип — один раз.
          </p>
        </div>
      </header>

      <div className="space-y-2">
        {BOOSTERS_CONFIG.map((booster) => {
          const Icon = BOOSTER_ICONS[booster.key] ?? Sparkles;
          const bought = Boolean(boughtKeys[booster.key]);
          const busy = busyKey === booster.key;
          const affordable = nextPrice !== null && chips >= nextPrice;
          const disabled = busy || bought || limitReached || !affordable;
          const priceLabel = bought ? 'Куплено' : nextPrice === null ? 'Лимит дня' : `${nextPrice} Чип`;
          // Активный таймер показываем только у своих эффектов: реген и щит живут
          // в stats, второй ролл — флаг «ждёт взлома».
          const activeLeftMs = booster.effect.kind === 'regen' ? turboLeftMs : booster.effect.kind === 'heat' ? shieldLeftMs : 0;
          const waiting = booster.effect.kind === 'second_roll' && player?.stats.secondRollReady === true;

          return (
            <article
              key={booster.key}
              data-qa={`booster-card-${booster.key}`}
              data-status={bought ? 'bought' : limitReached ? 'locked' : affordable ? 'available' : 'poor'}
              className={`rounded-xl border p-3 transition-[border-color,background-color] duration-150 ${
                bought
                  ? 'border-emerald-400/25 bg-emerald-950/15'
                  : 'border-[rgba(var(--ui-secondary-rgb),0.35)] bg-[var(--ui-panel-deep)]/55'
              }`}
            >
              <div className="flex items-start gap-2">
                <span
                  className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg"
                  style={{ background: 'rgba(var(--ui-secondary-rgb),0.14)', color: booster.accent }}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-[13px] font-bold leading-snug text-white">{booster.name}</h3>
                    <span className="shrink-0 rounded-md bg-[rgba(var(--ui-track),0.5)] px-1.5 py-0.5 text-[11px] font-bold text-slate-300">
                      {booster.durationLabel}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">{booster.description}</p>
                  {activeLeftMs > 0 ? (
                    <p data-qa={`booster-active-${booster.key}`} className="mt-1 text-[11px] font-bold text-[var(--ui-success)]">
                      Действует · {formatCountdown(activeLeftMs / 1000)}
                    </p>
                  ) : null}
                  {waiting ? (
                    <p data-qa={`booster-active-${booster.key}`} className="mt-1 text-[11px] font-bold text-[var(--ui-success)]">
                      Ждёт следующего успешного взлома
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-slate-800/70 px-1.5 py-0.5 text-[11px] font-bold text-slate-400">
                  <span className="truncate">
                    {bought ? 'Уже сегодня' : limitReached ? 'Покупки на сегодня закрыты' : `В кошельке ${chips}`}
                  </span>
                </span>
                <button
                  type="button"
                  data-qa={`booster-buy-${booster.key}`}
                  disabled={disabled}
                  aria-disabled={disabled}
                  onClick={() => void buy(booster.key)}
                  aria-label={`Купить бустер: ${booster.name}`}
                  className={`inline-flex min-h-[44px] min-w-[92px] items-center justify-center gap-1 rounded-lg px-3 font-display text-[11px] font-extrabold transition-transform duration-150 ${
                    !disabled
                      ? 'bg-[var(--ui-secondary)] text-[var(--ui-on-primary)] active:scale-[0.97] cursor-pointer'
                      : 'bg-slate-800/70 text-slate-400 disabled:cursor-default'
                  }`}
                >
                  {busy ? 'Покупаем…' : priceLabel}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
