import { AnimatePresence, motion } from 'framer-motion';
import { Gift, Sparkles, X } from 'lucide-react';
import React from 'react';
import { useGame } from '../context/GameContext';
import { CryptoIcon } from './ui-icons';
import { formatCompact } from '../lib/format';
import { ModalFrame } from './ModalFrame';
import { TutorialModal } from './TutorialModal';

export const ModalsAndOverlays: React.FC = () => {
  const {
    player,
    dailyModalOpen,
    setDailyModalOpen,
    offlineModalEarned,
    offlineModalTaps,
    offlineModalRetention,
    newPlayerMode,
    dismissOfflineModal,
    claimDailyBonus,
    busyKey,
    nowMs,
  } = useGame();

  if (!player) return null;

  const canClaimDaily =
    !player.lastDailyClaim ||
    (nowMs - new Date(player.lastDailyClaim).getTime()) / (1000 * 3600) >= 20;

  return (
    <>
      <TutorialModal />
      {/* Модалка накопленного оффлайн пассивного дохода (v5.6: retention-claim).
          Рендерится ТОЛЬКО через ModalFrame: без карточки подложки не бывает,
          а при активном онбординге модал не показывается вовсе. */}
      <AnimatePresence>
        <ModalFrame
          open={!newPlayerMode && offlineModalEarned !== null && offlineModalEarned > 0}
          backdropClassName="fixed inset-0 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          cardClassName="w-full max-w-sm rounded-2xl bg-[var(--ui-panel)] border border-[rgba(var(--ui-primary-rgb),0.45)] p-5 text-center shadow-[0_0_40px_rgba(var(--ui-primary-rgb),0.2)]"
        >
          <Sparkles className="w-10 h-10 text-[var(--ui-success)] mx-auto mb-2" />
          <h3 className="font-display text-[20px] font-extrabold text-white">
            {offlineModalRetention ? 'Пока тебя не было…' : 'Пассивный майнинг завершён!'}
          </h3>
          <p className="text-[13px] text-slate-300 mt-1">
            {offlineModalRetention
              ? 'Стол работал без тебя: карточки платили половину обычной ставки, максимум 8 часов. Только Data — опыт, Crypto и чипы падают лишь за игру.'
              : 'Пока вы были оффлайн, ваши серверы и команда заработали. Только Data — опыт, Crypto и чипы падают лишь за игру. Копилка живёт максимум 8 часов и работает лишь в те сутки, где вы наиграли 8 минут.'}
          </p>
          <div className="my-4 py-3 rounded-xl bg-[var(--ui-panel-deep)] border border-[var(--ui-success)]/35 font-display text-[28px] font-black text-[var(--ui-success)]">
            +{formatCompact(offlineModalEarned ?? 0)} DATA
          </div>
          {offlineModalTaps > 0 && (
            <p className="text-[11px] text-slate-400 -mt-2 mb-1">
              в том числе {formatCompact(offlineModalTaps)} фоновых тапов × сила клика
            </p>
          )}
          <p className="text-[11px] text-slate-500 mb-3">
            {offlineModalRetention
              ? 'забрать можно один раз за сессию — копилка очистится'
              : 'карточки в оффлайне платят 50% от обычной ставки'}
          </p>
          <button
            type="button"
            onClick={dismissOfflineModal}
            data-qa-action="collect-offline"
            className="w-full py-2.5 rounded-xl bg-[var(--ui-primary)] text-[var(--ui-on-primary)] font-display font-bold text-[16px] cursor-pointer"
          >
            {offlineModalRetention ? 'Collect — забрать Data' : 'Забрать и продолжить'}
          </button>
        </ModalFrame>
      </AnimatePresence>

      {/* Модалка ежедневного бонуса Crypto (Шаг 9 и раздел 2 ТЗ) */}
      <AnimatePresence>
        {dailyModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setDailyModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.92, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.92, y: 16 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-[var(--ui-panel)] border border-[var(--ui-success)]/40 p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Gift className="w-5 h-5 text-[var(--ui-success)]" />
                  <h3 className="font-display font-bold text-[16px] text-white">
                    Ежедневный Крипто-Дроп
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setDailyModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="text-[13px] text-slate-300">
                Заходи каждый день без пропусков, чтобы получать премиальную валюту{' '}
                <strong className="text-purple-300">Crypto</strong> и пакеты Data!
              </p>

              <div className="grid grid-cols-7 gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                  const claimed = day <= player.dailyStreak;
                  const nextTarget = (player.dailyStreak % 7) + 1 === day && canClaimDaily;
                  return (
                    <div
                      key={day}
                      className={`rounded-xl p-2 text-center border ${
                        nextTarget
                          ? 'bg-[var(--ui-success)]/20 border-[var(--ui-success)] text-white'
                          : claimed
                            ? 'bg-[rgba(var(--ui-primary-rgb),0.15)] border-[rgba(var(--ui-primary-rgb),0.40)] text-[var(--ui-primary)]'
                            : 'bg-[var(--ui-panel-deep)] border-slate-800 text-slate-400'
                      }`}
                    >
                      <div className="text-[11px]">Д{day}</div>
                      <div className="font-bold text-[13px] mt-1 flex items-center justify-center gap-0.5">+{3 + day * 2}<CryptoIcon className="h-3 w-3" /></div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={!canClaimDaily || busyKey === 'daily'}
                onClick={() => void claimDailyBonus()}
                className="w-full py-3 rounded-xl font-display font-bold text-[16px] bg-[var(--ui-success)] text-[var(--ui-on-primary)] disabled:opacity-40 transition cursor-pointer"
              >
                {canClaimDaily
                  ? 'Получить ежедневный бонус!'
                  : 'Уже получено сегодня — возвращайся завтра!'}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </>
  );
};
