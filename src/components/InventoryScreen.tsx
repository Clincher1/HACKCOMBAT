import { Package as PackageGlyph, Sparkles, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ENERGY_DRINK_ITEM_KEY,
  getConsumableItem,
  INVENTORY_SLOT_CAP,
} from '../../shared/consumables.config';
import type { ApiSyncResponse, ItemRarity } from '../../shared/types';
import { useGame } from '../context/GameContext';
import { apiRequest } from '../lib/api';
import { withAlpha } from '../lib/colors';
import { ModalFrame } from './ModalFrame';

/**
 * HACKER KOMBAT — v1.9: «Снаряжение» (бывший инвентарь) — нижний шит.
 * ----------------------------------------------------------------------------
 * Что было: экран-модал на всю высоту вьюпорта. Двенадцать слотов рисовались
 * пустыми рамками, одиннадцать из них растягивали карточку выше экрана, а
 * крестик уезжал за верхнюю границу вместе с заголовком. Закрыть панель можно
 * было только им — и игрок оставался заперт в сетке.
 *
 * Что стало:
 *   • шит прижат к низу и растёт по содержимому, но не выше 70 % вьюпорта;
 *     заголовок и крестик — вне прокручиваемой зоны, поэтому видны всегда;
 *   • закрывается четырьмя способами: крестик, тап по затемнению, свайп вниз
 *     за ручку и системная «назад» (history back);
 *   • пустые слоты больше не рамки: одна компактная строка «Свободно слотов».
 *
 * Логика не тронута: данные только с сервера (`player.items`), применение —
 * POST /api/inventory с action: 'use', таймер и свечение панели читают серверный
 * `stats.regenBoostUntil`. Экран по-прежнему ленивый чанк из HUD.
 */

export const INVENTORY_SHEET_TITLE = 'Снаряжение';
export const INVENTORY_EMPTY_TITLE = 'Снаряжение пусто';
export const INVENTORY_EMPTY_HINT = 'Предметы появятся позже — здесь будут бафы и экипировка.';
/**
 * Метка нашей записи в history. Нужна ровно для одного: при закрытии крестиком
 * или оверлеем мы обязаны СНЯТЬ добавленную запись (`history.back()`), иначе
 * игрок после закрытия будет отматывать историю на лишний шаг.
 */
export const INVENTORY_HISTORY_FLAG = 'hkInventorySheet';

/** Рамка и подпись редкости — на токенах темы, без hex в разметке. */
const RARITY_TOKENS: Record<ItemRarity, { border: string; text: string; label: string }> = {
  common: { border: 'var(--ui-primary)', text: 'var(--ui-text-muted)', label: 'Обычный' },
  rare: { border: 'var(--ui-secondary)', text: 'var(--ui-secondary)', label: 'Редкий' },
  epic: { border: 'var(--ui-magic)', text: 'var(--ui-magic)', label: 'Эпический' },
};

/** mm:ss до конца эффекта. Отрицательное время — уже погасло. */
function formatRemaining(msLeft: number): string {
  const total = Math.max(0, Math.ceil(msLeft / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export interface InventoryScreenProps {
  open: boolean;
  onClose: () => void;
}

export const InventoryScreen: React.FC<InventoryScreenProps> = ({ open, onClose }) => {
  const { player, syncFromServer, pushClientAlert } = useGame();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasNewItems = player?.stats.hasNewItems === true;
  const passiveItemKey = player?.passiveItemKey ?? null;

  // Ссылка на актуальный onClose: эффект истории подписывается один раз на
  // открытие, а не на каждый рендер HUD (иначе pushState копился бы пачками).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  /**
   * Системная «назад»: пока шит открыт, в истории лежит наша запись. Нажатие
   * «назад» в Telegram/webview вызывает popstate → закрываем шит, а не уходим
   * со стола. При обычном закрытии снимаем свою запись, чтобы стопка не росла.
   */
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    const base = (window.history.state ?? {}) as Record<string, unknown>;
    window.history.pushState({ ...base, [INVENTORY_HISTORY_FLAG]: true }, '');
    let closedByHistory = false;
    const onPop = () => {
      closedByHistory = true;
      closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      const state = (window.history.state ?? {}) as Record<string, unknown>;
      if (!closedByHistory && state[INVENTORY_HISTORY_FLAG]) window.history.back();
    };
  }, [open]);

  // Открыли экран — точка «новый дроп» гаснет. Отметку ставит сервер: клиент
  // не может «прочитать» дроп, если его на сервере не было.
  useEffect(() => {
    if (!open || !hasNewItems) return;
    void apiRequest<ApiSyncResponse>('/api/inventory', 'POST', { action: 'seen' })
      .then((res) => syncFromServer(res))
      .catch(() => {});
  }, [open, hasNewItems, syncFromServer]);

  const boostUntilMs = useMemo(() => {
    const parsed = Date.parse(String(player?.stats.regenBoostUntil ?? ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }, [player?.stats.regenBoostUntil]);

  // Тик раз в секунду только пока панель открыта и эффект жив. Без зависимости
  // от стейта игры: перерисовывается подпись таймера, не весь HUD.
  useEffect(() => {
    if (!open || boostUntilMs <= 0) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, boostUntilMs]);

  const boostLeftMs = boostUntilMs > 0 ? boostUntilMs - nowMs : 0;
  const boostActive = open && boostLeftMs > 0;

  const applyItem = useCallback(
    async (itemKey: string) => {
      if (busyKey) return;
      setBusyKey(itemKey);
      try {
        // Эффект считает сервер; клиент только просит и берёт стейт из ответа.
        const res = await apiRequest<ApiSyncResponse>('/api/inventory', 'POST', { action: 'use', itemKey });
        syncFromServer(res);
      } catch (err) {
        pushClientAlert({
          type: 'warning',
          title: 'Предмет не применён',
          message: err instanceof Error ? err.message : 'Ошибка запроса',
        });
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, syncFromServer, pushClientAlert]
  );

  const items = (player?.items ?? []).filter((stack) => stack.qty > 0);
  // Ёмкость по-прежнему 12 типов (INVENTORY_SLOT_CAP) — сервер не выдаст 13-й.
  // Но пустые клетки больше не рисуются рамками: их заменяет одна строка.
  const freeSlots = Math.max(0, INVENTORY_SLOT_CAP - items.length);

  return (
    <ModalFrame
      open={open}
      zIndex={55}
      // Три двери закрытия живут в каркасе: тап по затемнению, свайп за ручку
      // и крестик (он ниже). Четвёртая — history back — в эффекте выше.
      onBackdropClick={onClose}
      onDragClose={onClose}
      backdropClassName="fixed inset-0 flex items-end justify-center bg-black/70 backdrop-blur-sm"
      cardClassName="flex w-full max-w-lg max-h-[70vh] flex-col overflow-hidden rounded-t-3xl border border-b-0 border-[rgba(var(--ui-primary-rgb),0.35)] bg-[var(--ui-panel)]"
    >
      <div data-qa="inventory-sheet" className="flex min-h-0 w-full flex-1 flex-col">
        {/* Шапка вне скролла: крестик и заголовок не могут уехать за экран. */}
        <div className="flex shrink-0 items-start justify-between gap-3 px-4 pb-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[rgba(var(--ui-primary-rgb),0.40)] bg-[var(--ui-panel-deep)] text-[var(--ui-primary)]">
              <PackageGlyph className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-[16px] font-extrabold text-white">
                {INVENTORY_SHEET_TITLE}
              </h2>
              <p data-qa="inventory-counter" className="mt-0.5 truncate text-[11px] text-slate-400">
                {items.length > 0
                  ? `Занято ${items.length} из ${INVENTORY_SLOT_CAP}`
                  : 'Расходники и пассивный чип'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-qa="inventory-close"
            aria-label="Закрыть снаряжение"
            className="grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-xl border border-slate-700 bg-[var(--ui-panel-deep)] text-slate-400 transition cursor-pointer hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          data-qa="inventory-scroll"
          className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-4"
        >
          {/* Активный временный эффект: таймер + лёгкое свечение панели. */}
          {boostActive ? (
            <div
              data-qa="inventory-effect-timer"
              data-active="true"
              className="inventory-effect flex items-center justify-between gap-2 rounded-2xl border border-[rgba(var(--ui-primary-rgb),0.45)] bg-[rgba(var(--ui-primary-rgb),0.10)] px-3 py-2"
            >
              <span className="min-w-0 truncate text-[11px] font-bold uppercase tracking-wide text-[var(--ui-primary)]">
                🥤 Энерго-напиток · реген ускорен
              </span>
              <span className="font-num text-[13px] tabular-nums text-white">{formatRemaining(boostLeftMs)}</span>
            </div>
          ) : null}

          {items.length === 0 ? (
            <div
              data-qa="inventory-empty"
              className="rounded-2xl border border-dashed border-[rgba(var(--ui-primary-rgb),0.35)] bg-[var(--ui-panel-deep)] px-4 py-6 text-center"
            >
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[rgba(var(--ui-primary-rgb),0.12)] text-[var(--ui-primary)]">
                <Sparkles className="h-5 w-5" />
              </span>
              <p className="mt-2.5 font-display text-[16px] font-extrabold text-white">{INVENTORY_EMPTY_TITLE}</p>
              <p className="mx-auto mt-1 max-w-[16rem] text-[11px] leading-relaxed text-slate-400">
                {INVENTORY_EMPTY_HINT}
              </p>
              <p
                data-qa="inventory-empty-slots"
                className="mt-3 rounded-xl border border-dashed border-[rgba(var(--ui-primary-rgb),0.28)] px-3 py-2 text-center text-[11px] font-bold text-slate-400"
              >
                Свободно слотов: {INVENTORY_SLOT_CAP}/{INVENTORY_SLOT_CAP}
              </p>
            </div>
          ) : (
            <>
              <div data-qa="inventory-grid" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {items.map((stack) => {
                  const item = getConsumableItem(stack.key);
                  if (!item) return null;
                  const rarity = RARITY_TOKENS[item.rarity];
                  const busy = busyKey === item.key;
                  const passiveActive = item.passive === true && passiveItemKey === item.key;
                  const label = item.passive
                    ? passiveActive
                      ? 'Активен'
                      : 'Пассивно'
                    : item.usable
                      ? busy
                        ? 'Используем…'
                        : 'Использовать'
                      : 'Сработает сам';
                  return (
                    <article
                      key={item.key}
                      data-qa={`inventory-card-${item.key}`}
                      className="flex h-full min-w-0 flex-col gap-1.5 rounded-2xl border bg-[var(--ui-panel-deep)] p-2.5"
                      style={{ borderColor: withAlpha(rarity.border, passiveActive ? 0.9 : 0.55) }}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span
                          aria-hidden="true"
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[20px] leading-none"
                          style={{ background: withAlpha(rarity.border, 0.14) }}
                        >
                          {item.icon}
                        </span>
                        <span
                          className="rounded-lg px-1.5 py-0.5 font-num text-[11px] leading-none"
                          style={{ background: withAlpha(rarity.border, 0.16), color: rarity.text }}
                        >
                          ×{stack.qty}
                        </span>
                      </div>
                      {/* R1: имя переносится по словам, а не режется посреди слова.
                          На 320 px «Стержень охлаждения» встаёт в две строки — это
                          читаемо, в отличие от «Стержень охлаждени…». */}
                      <p className="min-w-0 break-words font-display text-[13px] font-bold leading-tight text-white">
                        {item.name}
                      </p>
                      <p className="text-[11px] leading-tight" style={{ color: rarity.text }}>
                        {rarity.label}
                        {item.durationLabel ? ` · ${item.durationLabel}` : ''}
                        {item.dailyLimit ? ` · ${item.dailyLimit}/сутки` : ''}
                        {/* Таймер живёт на карточке предмета: видно, что именно
                            действует сейчас и сколько осталось. */}
                        {item.key === ENERGY_DRINK_ITEM_KEY && boostActive
                          ? ` · ещё ${formatRemaining(boostLeftMs)}`
                          : ''}
                      </p>
                      {/* R1: описание показываем целиком. Раньше стоял line-clamp-3 —
                          текст обрывался на полуслове без намёка на продолжение, и
                          игрок не знал, есть ли он вообще. Карточки сетки тянутся по
                          самой высокой в ряду (h-full), кнопка прижата к низу. */}
                      <p data-qa="inventory-description" className="break-words text-[11px] leading-snug text-slate-400">
                        {item.description}
                      </p>
                      {item.passive && stack.qty > 1 ? (
                        <p className="text-[11px] leading-snug text-[var(--ui-secondary)]">
                          Дубликаты не стакаются — работает один чип.
                        </p>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void applyItem(item.key)}
                        disabled={item.passive === true || !item.usable || busy}
                        data-qa={`inventory-use-${item.key}`}
                        aria-label={`${item.passive ? 'Пассивный предмет' : 'Использовать'}: ${item.name}`}
                        className="mt-auto grid min-h-[44px] w-full place-items-center rounded-xl border px-2 font-display text-[11px] font-bold uppercase tracking-wide transition cursor-pointer active:scale-95 disabled:cursor-default disabled:opacity-50"
                        style={{
                          borderColor: withAlpha(rarity.border, 0.6),
                          background: withAlpha(rarity.border, 0.14),
                          color: rarity.text,
                        }}
                      >
                        {label}
                      </button>
                    </article>
                  );
                })}
              </div>

              {/* Пустые слоты не растягивают шит: вместо одиннадцати рамок —
                  одна строка. Ёмкость при этом видна честно: N/12. */}
              {freeSlots > 0 ? (
                <p
                  data-qa="inventory-empty-slots"
                  className="rounded-xl border border-dashed border-[rgba(var(--ui-primary-rgb),0.28)] bg-[rgba(var(--ui-primary-rgb),0.04)] px-3 py-2 text-center text-[11px] font-bold text-slate-400"
                >
                  Свободно слотов: {freeSlots}/{INVENTORY_SLOT_CAP}
                </p>
              ) : null}
            </>
          )}

          <p className="text-center text-[11px] leading-relaxed text-slate-500">
            Предметы выпадают за успешные взломы, контракты и уровни 5/10/15/20. Крипто-чип — трофей за 10 уровень.
          </p>
        </div>
      </div>
    </ModalFrame>
  );
};
