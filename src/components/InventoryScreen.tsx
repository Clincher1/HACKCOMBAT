import { Package as PackageGlyph, Sparkles, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
 * HACKER KOMBAT — v1.8: экран инвентаря («Предметы и эффекты»).
 * ----------------------------------------------------------------------------
 * Что здесь: сетка из 12 слотов и карточки выпавших предметов. Данные приходят
 * только с сервера (`player.items` из player_items), применение — POST
 * /api/inventory с action: 'use'. Экран ничего не начисляет и не считает эффекты
 * сам: после ответа стейт берётся из ответа сервера, поэтому расхождений быть
 * не может.
 *
 * Таймер и свечение панели — тоже НЕ расчёт эффекта, а отображение серверного
 * `stats.regenBoostUntil`: сервер уже учёл процент в скорости регена, клиенту
 * остаётся показать «сколько осталось». Если таймер отстанет на секунду — на
 * баланс это не влияет.
 *
 * Чего здесь намеренно нет: слотов экипировки, крафта и общего компонента
 * карточки с «Косметикой»/«Коллекцией». Это отдельные сущности, и связывать их
 * в один компонент — значит получить регрессию в двух готовых экранах.
 *
 * Только ленивый чанк: HUD подключает экран через React.lazy, поэтому
 * framer-motion внутри ModalFrame в главный бандл не попадает.
 */

export const INVENTORY_EMPTY_TITLE = 'Инвентарь пуст';
export const INVENTORY_EMPTY_HINT = 'Предметы появятся позже — здесь будут бафы и экипировка.';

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
  // Сетка фиксированная: 12 клеток, занятые сверху. Пустые клетки — это не
  // «заглушки ради красоты», а граница инвентаря: сервер не выдаст 13-й тип.
  const slots = Array.from({ length: INVENTORY_SLOT_CAP }, (_, index) => items[index] ?? null);

  return (
    <ModalFrame
      open={open}
      zIndex={55}
      cardClassName="w-full max-w-sm sm:max-w-lg rounded-3xl border border-[rgba(var(--ui-primary-rgb),0.35)] bg-[var(--ui-panel)] p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[rgba(var(--ui-primary-rgb),0.40)] bg-[var(--ui-panel-deep)] text-[var(--ui-primary)]">
            <PackageGlyph className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-display text-[16px] font-extrabold text-white">Инвентарь</h2>
            <p className="mt-0.5 truncate text-[11px] text-slate-400">
              {items.length > 0 ? `Занято ${items.length} из ${INVENTORY_SLOT_CAP}` : 'Снаряжение оператора'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          data-qa="inventory-close"
          aria-label="Закрыть инвентарь"
          className="grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-xl border border-slate-700 bg-[var(--ui-panel-deep)] text-slate-400 transition cursor-pointer hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Активный временный эффект: таймер + лёгкое свечение панели. Свечение —
          класс в index.css на токенах темы, поэтому тема меняет и его. */}
      {boostActive ? (
        <div
          data-qa="inventory-effect-timer"
          data-active="true"
          className="inventory-effect mt-3 flex items-center justify-between gap-2 rounded-2xl border border-[rgba(var(--ui-primary-rgb),0.45)] bg-[rgba(var(--ui-primary-rgb),0.10)] px-3 py-2"
        >
          <span className="min-w-0 truncate text-[11px] font-bold uppercase tracking-wide text-[var(--ui-primary)]">
            🥤 Энерго-напиток · реген ускорен
          </span>
          <span className="font-num text-[13px] tabular-nums text-white">{formatRemaining(boostLeftMs)}</span>
        </div>
      ) : null}

      {/*
        R6 (пакет «Правки прогона»): на десктопе карточка модала шире
        (sm:max-w-lg), а сетка идёт в три колонки — иначе при 10+ предметах
        правая половина модала оставалась пустой. Это правка ширины, не
        редизайн: те же карточки, тот же порядок, тот же ленивый чанк.
      */}
      {items.length === 0 ? (
        <div
          data-qa="inventory-empty"
          className="mt-3 rounded-2xl border border-dashed border-[rgba(var(--ui-primary-rgb),0.35)] bg-[var(--ui-panel-deep)] px-4 py-7 text-center"
        >
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[rgba(var(--ui-primary-rgb),0.12)] text-[var(--ui-primary)]">
            <Sparkles className="h-5 w-5" />
          </span>
          <p className="mt-2.5 font-display text-[16px] font-extrabold text-white">{INVENTORY_EMPTY_TITLE}</p>
          <p className="mx-auto mt-1 max-w-[16rem] text-[11px] leading-relaxed text-slate-400">
            {INVENTORY_EMPTY_HINT}
          </p>
        </div>
      ) : (
        <div data-qa="inventory-grid" className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {slots.map((stack, index) => {
            const item = stack ? getConsumableItem(stack.key) : null;
            if (!stack || !item) {
              return (
                <div
                  key={`slot-empty-${index}`}
                  data-qa="inventory-slot-empty"
                  aria-hidden="true"
                  className="min-h-[92px] rounded-2xl border border-dashed border-[rgba(var(--ui-primary-rgb),0.18)] bg-[rgba(var(--ui-primary-rgb),0.03)]"
                />
              );
            }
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
      )}

      <p className="mt-3 text-center text-[11px] leading-relaxed text-slate-500">
        Предметы выпадают за успешные взломы, контракты и уровни 5/10/15/20. Крипто-чип — трофей за 10 уровень.
      </p>
    </ModalFrame>
  );
};
