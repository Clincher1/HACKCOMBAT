import { motion } from 'framer-motion';
import { BookOpen, Cpu, Flame, Layers, Lock, Sparkles, Zap } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { getBaseUpgradeChipCost, getBaseUpgradePrice } from '../../shared/base.config';
import { priceHoursLabel } from '../../shared/pricing.config';
import {
  CARD_CATEGORIES,
  CARDS_CONFIG,
  CARD_TIERS,
  getCardIndexMultiplier,
  getCardPrice,
  getCardTierConfig,
  getMaxCardLevel,
} from '../../shared/cards.config';
import { BASE_UPGRADES_CONFIG } from '../../shared/base.config';
import { computeDerivedStats } from '../../shared/mechanics';
import { cardCpuUpkeep, isModuleTogglable, resolveCpuModules } from '../../shared/modules.config';
import { describeTierFlatBonus } from '../../shared/flatBonuses.config';
import type { CardCategory } from '../../shared/types';
import { BaseUpgradeList } from '../components/BaseUpgradeList';
import { useGame } from '../context/GameContext';
import { CheckIcon, ChipsIcon } from '../components/ui-icons';
import { formatCompact } from '../lib/format';
import { triggerHapticSelection } from '../lib/telegram';

type WorkshopTab = 'cards' | 'base';

export const UpgradesPage: React.FC = () => {
  const { player, buyCard, unlockTier, busyKey, openTutorial, setModuleEnabled } = useGame();
  const [tab, setTab] = useState<WorkshopTab>('cards');
  const [selectedCategory, setSelectedCategory] = useState<CardCategory>('hardware');

  const activeCategoryMeta = useMemo(
    () => CARD_CATEGORIES.find((c) => c.id === selectedCategory) ?? CARD_CATEGORIES[0],
    [selectedCategory]
  );

  if (!player) return null;

  const maxLevel = getMaxCardLevel(player.cardTier);
  const tierCfg = getCardTierConfig(player.cardTier);
  const nextTierCfg = player.cardTier < CARD_TIERS.length ? CARD_TIERS[player.cardTier] : null;
  const filteredCards = CARDS_CONFIG.filter((c) => c.category === selectedCategory);
  const totalLevels = player.derived.totalCardLevels;

  /**
   * v2.2: CPU-риг. Наличие `cpuReserved` в derived — сигнал, что флаг
   * CPU_UPKEEP_V1 включён на сервере (считает он, клиент только рисует).
   */
  const cpuRig = player.derived.cpuReserved !== undefined;
  const cpuPlan = cpuRig
    ? resolveCpuModules(player.cards, player.stats.cpuOff ?? [], player.derived.maxEnergy)
    : null;

  const baseAffordable = BASE_UPGRADES_CONFIG.filter((cfg) => {
    const lvl = player.baseUpgrades[cfg.key] ?? 0;
    if (lvl >= cfg.maxLevel) return false;
    return (
      player.data >= getBaseUpgradePrice(cfg, lvl, player.derived.level) &&
      player.chips >= getBaseUpgradeChipCost(cfg, lvl)
    );
  }).length;

  return (
    <div className="space-y-3.5 pb-4">
      {/* Шапка: уровень, чипы, тир */}
      <div className="rounded-2xl bg-[var(--ui-panel)] border border-[var(--ui-primary)]/25 p-3.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[13px] font-bold text-white flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[var(--ui-primary)] shrink-0" />
            <span>Мастерская Рабочего Стола (48 модулей)</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
            Каждые 5 уровней карточек = +1 Уровень игрока. Уровни всех модулей{' '}
            <strong className="text-[var(--ui-primary)]">{totalLevels}</strong>.
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
            Зелёная цифра — прибавка к доходу после следующего уровня. «Итого» — скорость до → после; баланс Data сверху — отдельно.
          </p>
        </div>
        <div className="text-right shrink-0 space-y-1">
          <div className="font-display text-[16px] font-extrabold text-[var(--ui-primary)]">
            УР. {player.derived.level}
          </div>
          <div className="text-[11px] font-bold text-[var(--ui-success)] flex items-center justify-end gap-1">
            <ChipsIcon className="inline h-3 w-3 align-[-1px]" /> {player.chips}
          </div>
          <button
            type="button"
            onClick={openTutorial}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--ui-success)] hover:underline cursor-pointer"
          >
            <BookOpen className="w-3 h-3" /> Что качать?
          </button>
        </div>
      </div>

      {/* Переключатель только игровых улучшений: косметика живёт в Кибер-Косметике */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => {
            triggerHapticSelection();
            setTab('cards');
          }}
          className={`py-2 rounded-xl text-[13px] font-bold flex items-center justify-center gap-1.5 border transition cursor-pointer ${
            tab === 'cards'
              ? 'bg-[var(--ui-primary)]/18 border-[var(--ui-primary)] text-[var(--ui-primary)]'
              : 'bg-[var(--ui-panel)] border-slate-800 text-slate-400'
          }`}
        >
          <Cpu className="w-4 h-4" /> Модули (48)
        </button>
        <button
          type="button"
          onClick={() => {
            triggerHapticSelection();
            setTab('base');
          }}
          className={`relative py-2 rounded-xl text-[13px] font-bold flex items-center justify-center gap-1.5 border transition cursor-pointer ${
            tab === 'base'
              ? 'bg-[var(--ui-success)]/18 border-[var(--ui-success)] text-[var(--ui-success)]'
              : 'bg-[var(--ui-panel)] border-slate-800 text-slate-400'
          }`}
        >
          <Layers className="w-4 h-4" /> База (10)
          {baseAffordable > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--ui-secondary)] text-white text-[11px] font-extrabold flex items-center justify-center">
              {baseAffordable}
            </span>
          )}
        </button>
      </div>

      {tab === 'base' ? (
        <BaseUpgradeList />
      ) : (
        <>
          {/* Блок Тира: потолок уровней и разблокировка */}
          <div className="rounded-2xl bg-[var(--ui-panel)] border border-[var(--ui-secondary)]/30 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-bold text-white flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[var(--ui-secondary)]" />
                {tierCfg.title}
              </div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[var(--ui-secondary)]/15 border border-[var(--ui-secondary)]/35 text-[var(--ui-secondary)] shrink-0">
                макс. Ур. {maxLevel}
              </span>
            </div>

            {/* v3.0 (пакет F): flat-бандл за открытый тир. Абсолютные прибавки —
                Data/час и запас CPU, без единого процента. */}
            <p data-qa="tier-flat-bonus" className="text-[11px] leading-relaxed text-slate-400">
              <span className="font-bold text-[var(--ui-success)]">Инфраструктура:</span>{' '}
              {describeTierFlatBonus(tierCfg.tier) ?? 'на Тире I бонуса нет — он идёт с Тира II'}
            </p>

            {nextTierCfg ? (
              (() => {
                const levelOk = player.derived.level >= nextTierCfg.requiredPlayerLevel;
                const chipsOk = player.chips >= nextTierCfg.chipCost;
                const dataOk = player.data >= nextTierCfg.dataCost;
                const canUnlock = levelOk && chipsOk && dataOk;
                return (
                  <>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      {nextTierCfg.description}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      <span
                        className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                          levelOk ? 'bg-[var(--ui-success)]/12 text-[var(--ui-success)]' : 'bg-slate-800/80 text-amber-300'
                        }`}
                      >
                        Ур. {nextTierCfg.requiredPlayerLevel}+
                      </span>
                      <span
                        className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                          chipsOk ? 'bg-[var(--ui-success)]/12 text-[var(--ui-success)]' : 'bg-slate-800/80 text-amber-300'
                        }`}
                      >
                        {nextTierCfg.chipCost} <ChipsIcon className="inline h-3 w-3 align-[-1px]" />
                      </span>
                      <span
                        className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                          dataOk ? 'bg-[var(--ui-success)]/12 text-[var(--ui-success)]' : 'bg-slate-800/80 text-amber-300'
                        }`}
                      >
                        {formatCompact(nextTierCfg.dataCost)} Data
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={!canUnlock || busyKey === 'tier'}
                      onClick={() => void unlockTier()}
                      className={`w-full py-2 rounded-xl font-display text-[13px] font-bold transition cursor-pointer ${
                        canUnlock
                          ? 'bg-gradient-to-r from-[var(--ui-secondary)] to-purple-500 text-white shadow-[0_0_16px_rgba(var(--ui-secondary-rgb),0.35)]'
                          : 'bg-[var(--ui-panel-deep)] text-slate-500 border border-slate-800 cursor-not-allowed'
                      }`}
                    >
                      {canUnlock
                        ? `ОТКРЫТЬ ТИР ${nextTierCfg.tier}`
                        : `Тир ${nextTierCfg.tier}: ${!levelOk ? `нужен Ур. ${nextTierCfg.requiredPlayerLevel}` : !chipsOk ? `нужно чипов: ${nextTierCfg.chipCost}` : 'нужно больше Data'}`}
                    </button>
                    <p data-qa="tier-flat-bonus-next" className="text-[11px] text-slate-500">
                      Включит: {describeTierFlatBonus(nextTierCfg.tier) ?? '—'}
                    </p>
                    <p className="text-[11px] text-slate-500 text-center">
                      Чипы падают с завершённых контрактов во вкладке «Взломы»
                    </p>
                  </>
                );
              })()
            ) : (
              <p className="text-[11px] text-[var(--ui-success)] font-bold">
                <CheckIcon className="mr-1 inline h-3 w-3 align-[-1px]" /> Тир IV открыт — все 48 модулей доступны до 60 уровня!
              </p>
            )}
          </div>

          {cpuRig && cpuPlan && (
            <div
              data-qa="cpu-rig"
              className="rounded-2xl bg-[var(--ui-panel)] border border-[var(--ui-primary)]/25 px-3.5 py-2 space-y-1"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className="flex items-center gap-1 text-[var(--ui-primary)]">
                  <Zap className="w-3 h-3" /> CPU модулей
                </span>
                <span className="font-num text-white tabular-nums">
                  {cpuPlan.reserved}/{player.derived.maxEnergy}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full border border-[var(--ui-border-muted)] bg-[var(--ui-track)]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[var(--ui-primary)] to-[var(--ui-success)]"
                  style={{ width: `${Math.min(100, (cpuPlan.reserved / Math.max(1, player.derived.maxEnergy)) * 100)}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                Свободно <strong className="text-[var(--ui-success)]">{cpuPlan.free}</strong> CPU ·
                следующий модуль от <strong className="text-[var(--ui-primary)]">{cpuPlan.nextUpkeep}</strong> ·
                выключено {cpuPlan.off.size}. Выключенный модуль не даёт дохода, но остаётся купленным.
              </p>
            </div>
          )}

          {/* Категории */}
          <div className="grid grid-cols-4 gap-1.5">
            {CARD_CATEGORIES.map((cat) => {
              const active = cat.id === selectedCategory;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    triggerHapticSelection();
                    setSelectedCategory(cat.id);
                  }}
                  className={`rounded-xl p-2 text-center border transition cursor-pointer ${
                    active
                      ? 'bg-[var(--ui-panel)] text-white'
                      : 'bg-[var(--ui-panel)] border-slate-800/90 text-slate-400 hover:text-slate-200'
                  }`}
                  style={active ? { borderColor: cat.accentColor } : undefined}
                >
                  <img
                    src={cat.iconUrl}
                    alt={cat.label}
                    loading="lazy"
                    className="w-6 h-6 mx-auto mb-1"
                  />
                  <div className="text-[11px] font-bold truncate">{cat.label}</div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between px-1 gap-2">
            <span className="text-[11px] font-bold" style={{ color: activeCategoryMeta.accentColor }}>
              {activeCategoryMeta.label} — {activeCategoryMeta.subtitle}
            </span>
          </div>

          {/* Сетка карточек */}
          <div className="grid grid-cols-2 gap-2.5">
            {filteredCards.map((card) => {
              const level = player.cards[card.key] ?? 0;
              const isMax = level >= maxLevel;
              const lockedByLevel = Boolean(card.minLevel && player.derived.level < card.minLevel);
              const price = getCardPrice(
                card,
                level,
                totalLevels,
                player.derived.cardPriceDiscountPct,
                player.derived.level
              );
              const canAfford = !isMax && !lockedByLevel && player.data >= price;
              const isBusy = busyKey === `card:${card.key}`;
              const indexMultiplier = getCardIndexMultiplier(card, totalLevels);

              // Показываем именно эффект следующего уровня, а не условное
              // `база × (уровень + 1)`. Сервер считает доход геометрически и
              // учитывает команду, питомцев, ветку и престиж — превью считает
              // тот же shared-механизм, поэтому итог можно честно сравнить с
              // цифрой Data/ч в верхней панели.
              const projectedDerived = isMax
                ? player.derived
                : computeDerivedStats({
                    cards: { ...player.cards, [card.key]: level + 1 },
                    team: player.team,
                    rep: player.rep,
                    heat:
                      player.heat +
                      (card.heatOnBuy
                        ? Math.round(card.heatOnBuy * player.derived.heatMultiplier)
                        : 0),
                    data: Math.max(0, player.data - price),
                    xp: player.xp,
                    prestigeCount: player.prestigeCount,
                    equippedSkin: player.equippedSkin,
                    equippedUi: player.stats.equippedUi,
                    equippedAvatar: player.stats.equippedAvatar,
                    pets: player.pets,
                    baseUpgrades: player.baseUpgrades,
                    cardTier: player.cardTier,
                    // v2.2: превью обязано видеть тот же выключенный набор,
                    // иначе «+X Data/ч» обещало бы доход выключенного модуля.
                    cpuOff: cpuRig ? player.stats.cpuOff ?? [] : undefined,
                    // v3.0: превью обязано считать с тем же flat-слоем, иначе
                    // дельта к Data/ч и тапу была бы отрицательной «на ровном месте».
                    flatBonuses: {
                      dataPerHour: player.derived.flatDataPerHour,
                      maxEnergy: player.derived.flatMaxEnergy,
                      clickPower: player.derived.flatClickPower,
                    },
                  });
              const dataGain = projectedDerived.dataPerHour - player.derived.dataPerHour;
              const tapGain = projectedDerived.clickPower - player.derived.clickPower;
              const heatGain = card.heatOnBuy
                ? Math.round(card.heatOnBuy * player.derived.heatMultiplier)
                : 0;
              const signedDataGain = `${dataGain >= 0 ? '+' : ''}${formatCompact(dataGain)}`;
              const signedTapGain = `${tapGain >= 0 ? '+' : ''}${formatCompact(tapGain)}`;
              const dataGainClass =
                dataGain < 0
                  ? 'bg-rose-500/12 text-rose-300'
                  : 'bg-[var(--ui-success)]/12 text-[var(--ui-success)]';
              const tapGainClass =
                tapGain < 0
                  ? 'bg-rose-500/12 text-rose-300'
                  : 'bg-[var(--ui-primary)]/12 text-[var(--ui-primary)]';

              return (
                <motion.div
                  key={card.key}
                  whileTap={canAfford ? { scale: 0.98 } : undefined}
                  className={`rounded-2xl border p-3 flex flex-col justify-between gap-2.5 ${
                    lockedByLevel
                      ? 'bg-[rgba(var(--ui-panel-rgb), 0.9)] border-slate-800/60 opacity-80'
                      : 'bg-[var(--ui-panel)]/95 border-slate-800/90'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="w-9 h-9 rounded-xl bg-[var(--ui-panel-deep)] border border-slate-800 flex items-center justify-center text-[20px] shrink-0">
                        {lockedByLevel ? <Lock className="w-4 h-4 text-slate-500" /> : card.iconGlyph}
                      </div>
                      {lockedByLevel ? (
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/12 border border-amber-500/35 text-[11px] font-bold text-amber-300">
                          Ур. {card.minLevel}+
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-md bg-[var(--ui-panel-deep)] border text-[11px] font-bold ${
                            isMax
                              ? 'border-[var(--ui-success)]/45 text-[var(--ui-success)]'
                              : 'border-slate-700/80 text-[var(--ui-primary)]'
                          }`}
                        >
                          Ур. {level}/{maxLevel}
                        </span>
                      )}
                    </div>

                    <div>
                      <h3 className="text-[13px] font-extrabold text-white leading-snug">{card.name}</h3>
                      <p className="text-[11px] text-slate-400 leading-relaxed mt-0.5 line-clamp-2">
                        {card.description}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {!isMax && (
                        <span
                          className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${dataGainClass}`}
                          title="Точное изменение общей скорости Data/ч после покупки следующего уровня"
                        >
                          {signedDataGain} Data/ч
                        </span>
                      )}
                      {!isMax && card.clickBonusPerLevel && (
                        <span
                          className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${tapGainClass}`}
                          title="Точное изменение Data за один тап после покупки следующего уровня"
                        >
                          {signedTapGain} Data/тап
                        </span>
                      )}
                      {!isMax && (
                        <span
                          className="w-full text-[11px] font-semibold text-slate-400 leading-snug"
                          title="Слева — текущий общий доход, справа — доход после покупки"
                        >
                          Итого Data/ч: {formatCompact(player.derived.dataPerHour)} → {formatCompact(projectedDerived.dataPerHour)}
                        </span>
                      )}
                      {card.energyMaxPerLevel && (
                        <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 flex items-center gap-0.5">
                          <Zap className="w-2.5 h-2.5" /> +{card.energyMaxPerLevel} Energy Max
                        </span>
                      )}
                      {card.heatOnBuy && (
                        <span
                          className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 flex items-center gap-0.5"
                          title="Heat с учётом текущей защиты от розыска"
                        >
                          <Flame className="w-2.5 h-2.5" /> +{heatGain} Heat
                        </span>
                      )}
                      {cpuRig && level > 0 && isModuleTogglable(card) && (
                        <button
                          type="button"
                          data-qa={`module-toggle:${card.key}`}
                          disabled={busyKey === `module:${card.key}`}
                          onClick={() => void setModuleEnabled(card.key, !cpuPlan?.enabled.has(card.key))}
                          className={`text-[11px] font-bold px-1.5 py-0.5 rounded border transition cursor-pointer ${
                            cpuPlan?.enabled.has(card.key)
                              ? 'bg-[var(--ui-success)]/12 text-[var(--ui-success)] border-[var(--ui-success)]/35'
                              : 'bg-[var(--ui-panel-deep)] text-slate-400 border-slate-700 hover:text-slate-200'
                          }`}
                          title="Выключенный модуль не даёт дохода и не держит CPU"
                        >
                          <Zap className="mr-0.5 inline w-2.5 h-2.5 align-[-1px]" />
                          {cardCpuUpkeep(card)} · {cpuPlan?.enabled.has(card.key) ? 'ВКЛ' : 'ВЫКЛ'}
                        </button>
                      )}
                      {!player.derived.economyV2 && indexMultiplier > 1.05 && (
                        <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-[var(--ui-secondary)]/12 text-[var(--ui-secondary)]">
                          индекс цен ×{indexMultiplier.toFixed(1)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex gap-px">
                      {Array.from({ length: maxLevel }).map((_, idx) => (
                        <div
                          key={idx}
                          className={`h-1 flex-1 rounded-full ${
                            idx < level ? 'bg-[var(--ui-primary)]' : idx === level ? 'bg-[var(--ui-primary)]/35' : 'bg-slate-800'
                          }`}
                        />
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={isMax || lockedByLevel || !canAfford || isBusy}
                      onClick={() => void buyCard(card.key)}
                      className={`w-full py-2 px-2.5 rounded-xl text-[13px] font-display font-bold transition cursor-pointer ${
                        isMax
                          ? 'bg-[var(--ui-success)]/15 text-[var(--ui-success)] border border-[var(--ui-success)]/35 cursor-default'
                          : lockedByLevel
                            ? 'bg-[var(--ui-panel-deep)] text-amber-300/75 border border-amber-500/25 cursor-not-allowed'
                            : canAfford
                              ? 'bg-[var(--ui-primary)] hover:bg-[var(--ui-primary)]/90 text-[var(--ui-on-primary)] shadow-[0_0_16px_rgba(var(--ui-primary-rgb),0.28)]'
                              : 'bg-[var(--ui-panel-deep)] text-slate-500 border border-slate-800 cursor-not-allowed'
                      }`}
                    >
                      {isMax
                        ? `МАКС. УР. ${maxLevel}`
                        : lockedByLevel
                          ? `Нужен Ур. ${card.minLevel}`
                          : isBusy
                            ? '⏳ Покупаю…'
                            : `Купить • ${formatCompact(price)}`}
                    </button>
                    {/* v6.6: цена привязана к доходу — показываем это в часах,
                        а не только в «попугаях» Data. */}
                    {!isMax && !lockedByLevel && (
                      <p
                        data-qa="card-price-hours"
                        className="text-center text-[11px] text-slate-500"
                      >
                        {priceHoursLabel(price, player.derived.level)}
                      </p>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
