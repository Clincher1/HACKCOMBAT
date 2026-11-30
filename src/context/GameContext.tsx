import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import { CARDS_CONFIG, getCardPrice, getMaxCardLevel } from '../../shared/cards.config';
import { ENERGY_REGEN_SECONDS } from '../../shared/mechanics';
import { configureFeatureFlags } from '../../shared/config';
import type {
  ApiSyncResponse,
  HackSessionState,
  GameAlert,
  LeaderboardEntry,
  LeaderboardSelf,
  LeaderboardSort,
  PlayerState,
  RetentionSnapshotPayload,
} from '../../shared/types';
import { ApiError, gameApi } from '../lib/api';
import { type BaseThemeConfig, type BaseThemeKey } from '../../shared/themes.config';
import { getTheme } from '../../shared/theme.config';
import { getBackdrop, type BackdropConfig } from '../../shared/backdrops.config';
import { isWorldV2Enabled } from '../../shared/config';
import type { WorldLocation } from '../../shared/world.config';
// Только тип: полные тексты глав остаются в ленивом чанке экрана «История».
import type { StorySnapshot } from '../../shared/story.config';

import { readActiveLocationById } from '../lib/world';
import { economyModifiers } from '../../shared/locations';
import { getDailyTaskDefinition } from '../../shared/dailyTasks.config';
import { resolveEquippedSkins } from '../../shared/skins.config';
import { cyberSound } from '../lib/sound';
import { reportClientError, trackFunnel } from '../lib/analytics';
import { markWeeklyGoalClaimFailed, markWeeklyGoalClaimed } from '../lib/weeklyTelemetry';
import { getGameWeekKey } from '../../shared/weeklyGoals.config';
import { isOnboardingV2Enabled } from '../../shared/config';
import { ONBOARDING_STEP_COUNT } from '../../shared/onboarding.config';
import {
  bestContractIncomePerHour,
  isContractReady,
  RETENTION_OFFLINE_MIN_CLAIM_DATA,
} from '../../shared/economy.config';
import { getMissionEntryCost, getMissionRewardScale } from '../../shared/hack.config';
import { MISSIONS_CONFIG } from '../../shared/missions.config';
import { isGameplayV3Enabled } from '../../shared/config';
import { isStepComplete, onboardingViewState } from '../lib/onboarding';
import { trackReferralFirstSession } from '../lib/referralTracking';
import {
  initTelegramProfile,
  peekTelegramProfile,
  renameDemoIdentity,
  triggerHapticImpact,
  triggerHapticNotification,
  type TelegramProfileInfo,
} from '../lib/telegram';

export interface GameContextValue {
  player: PlayerState | null;
  tgProfile: TelegramProfileInfo;
  loading: boolean;
  initError: string | null;
  retryInit: () => Promise<void>;
  busyKey: string | null;
  storageMode: 'supabase' | 'memory-fallback';
  alerts: GameAlert[];
  offlineModalEarned: number | null;
  offlineModalTaps: number;
  /** v5.6: модал показывает оффлайн-копилку retention (кнопка = реальный claim). */
  offlineModalRetention: boolean;
  dismissOfflineModal: () => void;
  /** v5.6: снимок retention-петли из init-ответа (оффлайн, стрик, напоминания). */
  retention: RetentionSnapshotPayload | null;
  /**
   * v6.8: сводка сюжета из того же ответа — какая глава активна, строка
   * «состояние мира» и сколько шагов можно забрать. Полные тексты глав живут
   * в ленивом чанке экрана «История», в главный бандл они не попадают.
   */
  story: StorySnapshot | null;
  /** v6.8: забрать награду за шаг (сервер проверяет прогресс и платит один раз). */
  claimStoryStep: (stepId: string) => Promise<void>;
  /** v5.6: забрать оффлайн-копилку (идемпотентно, платит сервер). */
  claimOffline: () => Promise<void>;
  /** v5.6: галочка «напоминать в Telegram» (default OFF). */
  setReminderOptIn: (value: boolean) => Promise<void>;
  dismissAlert: (id: string) => void;
  pushClientAlert: (alert: Omit<GameAlert, 'id'>) => void;
  lockdownRemainingSec: number;
  nowMs: number;
  soundMuted: boolean;
  toggleSound: () => void;
  dailyModalOpen: boolean;
  setDailyModalOpen: (v: boolean) => void;
  skinModalOpen: boolean;
  setSkinModalOpen: (v: boolean) => void;
  tutorialModalOpen: boolean;
  tutorialUnseen: boolean;
  openTutorial: () => void;
  closeTutorial: () => void;
  tapHack: () => boolean;
  buyCard: (cardKey: string) => Promise<void>;
  /**
   * v2.2: переключатель модуля (CPU-риг). Ошибка сервера («не хватает CPU»)
   * приходит обычным алертом через runAction — отдельный канал не нужен.
   */
  setModuleEnabled: (cardKey: string, enabled: boolean) => Promise<void>;
  startMission: (missionKey: string) => Promise<void>;
  claimMission: (missionId: string) => Promise<void>;
  skipMission: (missionId: string) => Promise<void>;
  refreshMissions: () => Promise<void>;
  /** v5.7: геймплей v3 — контракт основной доход, тап убран со стола. */
  gameplayV3: boolean;
  /** Доход в час по лучшему доступному контракту (для HUD вместо силы тапа). */
  contractIncomePerHour: number;
  /** Сколько активных контрактов уже готовы к сбору награды. */
  readyContracts: number;
  hireNpc: (npcKey: string) => Promise<void>;
  unlockTier: () => Promise<void>;
  buyBaseUpgrade: (upgradeKey: string) => Promise<void>;
  petAction: (action: 'buy' | 'feed', petKey: string) => Promise<void>;
  trackEvent: (event: string, value?: number) => void;
  claimDailyBonus: () => Promise<void>;
  resolveDailyIncident: (choiceKey: string) => Promise<void>;
  claimDailyTask: (taskKey: string) => Promise<void>;
  /** v1.6: забрать награду за цель дня по её индексу на доске (0–2). */
  claimDailyGoal: (goalIndex: number) => Promise<void>;
  /** v2.0 (пакет E): сбор награды за недельную цель — по индексу доски. */
  claimWeeklyGoal: (goalIndex: number) => Promise<void>;
  /**
   * Оптимистичные заборы наград: id (`daily:<key>`, `season:<action>`) уже
   * отмечены как полученные в UI, ответ сервера ещё летит. Нужен карточкам
   * заданий, чтобы тап отвечал мгновенно и без ожидания API.
   */
  pendingClaims: ReadonlySet<string>;
  /** v6.1: забор награды за контракт дня (Data / Crypto / Chips). */
  claimContract: (contractId: string) => Promise<void>;
  /** v6.3: активировать сезонный леденец (×2 Data на час, раз в сутки). */
  activateLollipop: () => Promise<void>;
  /**
   * v6.2: активный взлом. start списывает CPU Charge и открывает сессию,
   * finish отправляет итог и возвращает подтверждённые сервером числа.
   * Обе операции идут через общий runAction (очередь, busyKey, алерты).
   */
  startHack: (difficulty: string) => Promise<HackSessionState | null>;
  finishHack: (
    sessionId: string,
    safeHits: number,
    trapHits: number
  ) => Promise<HackSessionState | null>;
  claimSeasonEvent: (action: 'claim_participation' | 'claim_mastery') => Promise<void>;
  buyOrEquipSkin: (skinKey: string) => Promise<void>;
  buyOrEquipProfileFrame: (frameKey: string) => Promise<void>;
  setInventoryVisibility: (itemKey: string, visible: boolean) => Promise<void>;
  /** Применить серверный ответ, полученный не через runAction (ленивые экраны). */
  syncFromServer: (res: ApiSyncResponse) => void;
  /** Выбранная бесплатная базовая тема (v3.6.1). */
  baseTheme: BaseThemeConfig;
  setBaseTheme: (key: BaseThemeKey) => Promise<void>;
  /** v4.1: выбранный «вид из окна» (undefined — сцена по уровню). */
  deskBackdrop: BackdropConfig | undefined;
  setDeskBackdrop: (key: string) => Promise<void>;
  clearHeatLockdown: () => Promise<void>;
  triggerPrestige: () => Promise<void>;
  leaderboard: LeaderboardEntry[];
  /** По какой метрике построена таблица (data / xp / level). */
  leaderboardSort: LeaderboardSort;
  /** Своё место в рейтинге (null — гость или рейтинг недоступен). */
  leaderboardSelf: LeaderboardSelf | null;
  setLeaderboardSort: (sort: LeaderboardSort) => void;
  refreshLeaderboard: (sort?: LeaderboardSort) => Promise<void>;
  updateDemoName: (newName: string) => Promise<void>;
  /** Последние результаты операций в текущей сессии (локальный UX-архив, без БД). */
  missionHistory: GameAlert[];
  /** v5.4: гейт первого сеанса активен (онбординг ещё не пройден). */
  newPlayerMode: boolean;
  /** v5.4: текущий шаг онбординга 1..3. */
  onboardingStep: number;
  /** v5.4: отметить онбординг пройденным — persist в stats, без нового эндпоинта. */
  completeOnboarding: () => void;
  /** v5.5: включён ли мир «День хакера» (WORLD_V2). */
  worldEnabled: boolean;
  /** v5.5: где игрок сейчас. Нет отметки в stats — значит Комната. */
  activeLocation: WorldLocation;
  /** v5.5: переезд. Сервер проверяет открытость локации по уровню. */
  setLocation: (locationId: string) => Promise<void>;
}

/**
 * Необязательные наблюдатели результата действия (v2.1).
 *
 * Нужны телеметрии: runAction ловит отказ сам (алерт + перезапрос правды), а
 * наружу отдаёт только void, поэтому «успех или отказ» знает лишь он. Хуки
 * вызываются ПОСЛЕ применения синка/алерта и не могут испортить ни экономику,
 * ни очередь: любое их исключение глушится, промис действия не отклоняется.
 */
interface ActionResultHooks {
  onSuccess?: (res: ApiSyncResponse) => void;
  onError?: (err: unknown) => void;
}

/** Вызов хука без права уронить игровой процесс. */
function runActionHook<T>(hook: ((arg: T) => void) | undefined, arg: T): void {
  if (!hook) return;
  try {
    hook(arg);
  } catch {
    // Наблюдатель (аналитика) молчит — игрок ничего не замечает.
  }
}

function isMissionOutcomeAlert(alert: GameAlert): boolean {
  return (
    (alert.type === 'success' && alert.title.includes('взломана')) ||
    (alert.type === 'info' && alert.title.includes('частичный доступ')) ||
    (alert.type === 'penalty' && alert.title.includes('взлом сорвался'))
  );
}

/**
 * Локально двигаем только счётчики, которые напрямую зависят от тапа.
 * Сервер всё равно подтвердит их при ближайшем batch-ответе, поэтому это
 * лишь быстрый UX-слой: кнопка «Забрать» становится готовой сразу после
 * последнего нужного тапа, а не через задержку отправки batch.
 */
function incrementOptimisticTapProgress(stats: PlayerState['stats']): PlayerState['stats'] {
  const nextStats = { ...stats };

  if (stats.dailyTasks) {
    const progress = { ...stats.dailyTasks.progress };
    for (const taskKey of stats.dailyTasks.taskKeys) {
      const task = getDailyTaskDefinition(taskKey);
      if (task?.kind !== 'tap') continue;
      progress[taskKey] = Math.min(task.target, (progress[taskKey] ?? 0) + 1);
    }
    nextStats.dailyTasks = { ...stats.dailyTasks, progress };
  }

  if (stats.seasonEvent) {
    const dayKey = String(stats.seasonEvent.currentDay);
    const day = stats.seasonEvent.days[dayKey];
    if (day && !day.completed) {
      const progress = { ...day.progress };
      for (const task of day.tasks) {
        if (task.kind !== 'tap') continue;
        progress[task.key] = Math.min(task.target, (progress[task.key] ?? 0) + 1);
      }
      nextStats.seasonEvent = {
        ...stats.seasonEvent,
        days: { ...stats.seasonEvent.days, [dayKey]: { ...day, progress } },
      };
    }
  }

  return nextStats;
}


/** 'var(--ui-primary)' -> '0, 240, 255' — нужен для rgba(var(--ui-primary-rgb), 0.2). */
function hexToRgbTriplet(hex: string): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return '0, 240, 255';
  return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
}

/**
 * v5.6-fix: контекст экспортируется, чтобы QA мог отрендерить оверлеи на
 * подготовленном состоянии игрока (scripts/qa/overlays.ts) и проверить
 * инвариант «подложка только вместе с карточкой» без живой сети.
 */
export const GameContext = createContext<GameContextValue | null>(null);

// ============================================================================
// Настройки отправки кликов (v3.1).
// Задача: быстрый «палец» не должен ловить rate-limit и терять клики.
//  • CLICK_MAX_BATCH   — сколько кликов уходит в одном запросе (сервер разрешает до 60);
//  • CLICK_MIN_GAP_MS  — минимальная пауза между запросами (анти-дребезг);
//  • CLICK_FLUSH_DELAY_MS — как долго копим клики, если их набралось мало;
//  • CLICK_QUEUE_LIMIT — предохранитель, чтобы очередь не росла бесконечно.
// ============================================================================
const CLICK_MAX_BATCH = 20;
// Быстрый хвост кликов: игрок видит серверную синхронизацию почти сразу,
// но мы всё ещё оставляем паузу, чтобы не превращать живой тап в HTTP-флуд.
const CLICK_MIN_GAP_MS = 300;
const CLICK_FLUSH_DELAY_MS = 250;
const CLICK_QUEUE_LIMIT = 600;


/**
 * v6.5: множитель Data от места работы для оптимистичного тапа. Сервер считает
 * так же (gameEngine → locationEconomy), поэтому счётчик не прыгает назад.
 */
export function tapDataBoost(player: PlayerState): number {
  return economyModifiers(player.stats.locationId, isWorldV2Enabled()).data;
}

export const GameProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // v1.4: синхронный снимок для первого рендера; настоящий профиль приходит
  // из initTelegramProfile() перед первым запросом к API (SDK грузится лениво).
  const [tgProfile, setTgProfile] = useState<TelegramProfileInfo>(() => peekTelegramProfile());
  const [player, setPlayer] = useState<PlayerState | null>(null);
  // Базовая тема — производная от player.stats.baseTheme (сервер — источник истины).
  // v4.1: активный «вид из окна». Живёт в stats, поэтому переживает Престиж.
  const deskBackdrop = useMemo<BackdropConfig | undefined>(
    () => getBackdrop(player?.stats.deskBackdrop),
    [player?.stats.deskBackdrop]
  );

  // v5.5: мир «День хакера». Флаг читается один раз за рендер — он статичный,
  // но env/window-переменные могут меняться в рантайме без перезагрузки.
  const worldEnabled = isWorldV2Enabled();
  // v6.5: зависимость — только id локации. Раньше мемо зависело от всего
  // объекта stats, поэтому бэкдроп и полоса локаций пересобирались на каждом
  // тапе, хотя место не менялось.
  const activeLocation = useMemo<WorldLocation>(
    () => readActiveLocationById(player?.stats.locationId),
    [player?.stats.locationId]
  );

  // v1.7: оформление задаёт ТЕМА, а не набор переключателей skin/baseTheme.
  // Пока тема одна (miami_desk) — вид прежний, но источник один.
  const baseTheme = useMemo<BaseThemeConfig>(
    () => getTheme(player?.stats.themeId).rendering,
    [player?.stats.themeId]
  );
  const [loading, setLoading] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  // v6.0: оптимистичные заборы наград. Ключ попадает сюда ДО запроса, поэтому
  // карточка задания переключается в «Получено» в том же кадре, что и тап.
  const [pendingClaims, setPendingClaims] = useState<ReadonlySet<string>>(() => new Set());
  const busyKeyRef = useRef<string | null>(null);
  // Все изменяющие состояние действия идут через одну клиентскую очередь.
  // Иначе быстрый тап по двум разным карточкам мог отправить два POST
  // параллельно: ответы приходили в другом порядке и визуально откатывали
  // баланс назад, хотя сервер всё сохранил правильно.
  const actionQueueRef = useRef<Promise<void>>(Promise.resolve());
  const queuedActionKeysRef = useRef<Set<string>>(new Set());
  const initInFlightRef = useRef<Promise<void> | null>(null);
  const [storageMode, setStorageMode] = useState<'supabase' | 'memory-fallback'>('memory-fallback');
  const [alerts, setAlerts] = useState<GameAlert[]>([]);
  // Короткий локальный журнал помогает понять результат после исчезновения toast.
  // Это намеренно не PlayerState: экономика и постоянные данные остаются на сервере.
  const [missionHistory, setMissionHistory] = useState<GameAlert[]>([]);
  const [offlineModalEarned, setOfflineModalEarned] = useState<number | null>(null);
  // v5.6: retention-снимок живёт рядом с игроком: модал и streak bar читают его.
  const [retention, setRetention] = useState<RetentionSnapshotPayload | null>(null);
  // v6.8: снимок сюжета. Живёт рядом с игроком и обновляется любым ответом API.
  const [story, setStory] = useState<StorySnapshot | null>(null);
  const [offlineModalRetention, setOfflineModalRetention] = useState(false);
  const [offlineModalTaps, setOfflineModalTaps] = useState<number>(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [soundMuted, setSoundMuted] = useState(() => cyberSound.isMuted());
  const [dailyModalOpen, setDailyModalOpen] = useState(false);
  const [skinModalOpen, setSkinModalOpen] = useState(false);
  const [tutorialModalOpen, setTutorialModalOpen] = useState(false);
  const [tutorialUnseen, setTutorialUnseen] = useState(() => {
    try {
      return localStorage.getItem('hk_tutorial_seen_v1') !== '1';
    } catch {
      return true;
    }
  });
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardSort, setLeaderboardSort] = useState<LeaderboardSort>('data');
  const [leaderboardSelf, setLeaderboardSelf] = useState<LeaderboardSelf | null>(null);

  const openTutorial = useCallback(() => {
    setTutorialModalOpen(true);
    setTutorialUnseen(false);
    try {
      localStorage.setItem('hk_tutorial_seen_v1', '1');
    } catch {
      // ignore storage quota
    }
  }, []);

  const closeTutorial = useCallback(() => {
    setTutorialModalOpen(false);
  }, []);

  const pendingClicksRef = useRef<number>(0);
  const flushingRef = useRef<boolean>(false);
  /** Промис текущей отправки кликов: покупка не должна обгонять её (иначе сервер видит старый баланс). */
  const inflightClickRef = useRef<Promise<unknown> | null>(null);
  const flushTimerRef = useRef<number | null>(null);
  const lastFlushAtRef = useRef<number>(0);
  const backoffUntilRef = useRef<number>(0);
  const hiddenAtRef = useRef<number>(0);

  // Toasts are a single non-blocking queue item, not a stack. Several alerts
  // from one server action used to pile up and force the player to close each
  // one by hand. The next alert is shown only after the current one disappears.
  const pushAlerts = useCallback((incoming?: GameAlert[]) => {
    if (!incoming || incoming.length === 0) return;
    const visibleAlert =
      incoming.find((a) => a.type === 'penalty' || a.type === 'warning') ?? incoming[incoming.length - 1];
    setAlerts([visibleAlert]);
    const hasPenalty = incoming.some((a) => a.type === 'penalty');
    if (hasPenalty) {
      cyberSound.playAlarm();
      triggerHapticNotification('error');
    } else {
      cyberSound.playMissionSuccess();
      triggerHapticNotification('success');
    }
  }, []);

  const pushClientAlert = useCallback((alert: Omit<GameAlert, 'id'>) => {
    const item: GameAlert = { ...alert, id: `${Date.now()}-${Math.random()}` };
    setAlerts([item]);
    if (alert.type === 'warning' || alert.type === 'penalty') {
      cyberSound.playAlarm();
      triggerHapticNotification('warning');
    }
  }, []);

  // Stable reference is important: AlertStack uses it in its timer effect.
  // An inline callback here changed every second with the HUD tick and reset
  // the auto-dismiss timer indefinitely.
  const dismissAlert = useCallback((id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const applyServerSync = useCallback(
    (res: ApiSyncResponse, showOfflineModal = false) => {
      setStorageMode(res.storageMode);
      // Сохраняем локально ещё не отправленные клики поверх серверного снэпшота, чтобы счётчик не прыгал назад
      const unsent = pendingClicksRef.current;
      const adjustedPlayer: PlayerState =
        unsent > 0
          ? {
              ...res.player,
              data:
                Math.round((res.player.data + unsent * res.player.derived.clickPower * tapDataBoost(res.player)) * 100) /
                100,
              energy: Math.max(0, res.player.energy - unsent),
              totalClicks: res.player.totalClicks + unsent,
              // Показатели тап-поручения и сезонной цели тоже двигаются сразу,
              // пока хвост находится в очереди. Сервер всё равно повторно
              // проверяет их при фактическом claim.
              stats: {
                ...res.player.stats,
                ...(res.player.stats.dailyTasks
                  ? {
                      dailyTasks: {
                        ...res.player.stats.dailyTasks,
                        progress: Object.fromEntries(
                          Object.entries(res.player.stats.dailyTasks.progress).map(([key, value]) => {
                            const task = getDailyTaskDefinition(key);
                            return [
                              key,
                              task?.kind === 'tap'
                                ? Math.min(task.target, value + unsent)
                                : value,
                            ];
                          })
                        ),
                      },
                    }
                  : {}),
                ...(res.player.stats.seasonEvent
                  ? {
                      seasonEvent: (() => {
                        const seasonEvent = res.player.stats.seasonEvent;
                        const dayKey = String(seasonEvent.currentDay);
                        const day = seasonEvent.days[dayKey];
                        if (!day || day.completed) return seasonEvent;
                        const progress = Object.fromEntries(
                          Object.entries(day.progress).map(([key, value]) => {
                            const task = day.tasks.find((candidate) => candidate.key === key);
                            return [
                              key,
                              task?.kind === 'tap'
                                ? Math.min(task.target, value + unsent)
                                : value,
                            ];
                          })
                        );
                        return {
                          ...seasonEvent,
                          days: { ...seasonEvent.days, [dayKey]: { ...day, progress } },
                        };
                      })(),
                    }
                  : {}),
              },
            }
          : res.player;

      setPlayer(adjustedPlayer);
      // ECONOMY_V2: сервер — источник правды о кривой. Клиент обязан считать
      // цены тем же флагом, иначе он покажет старую цену, а сервер спишет новую.
      // Поэтому флаг выставляется из payload до рендера цен, а не из VITE_*-переменной.
      if (typeof adjustedPlayer.derived?.economyV2 === 'boolean') {
        configureFeatureFlags({ economyV2: adjustedPlayer.derived.economyV2 });
      }
      // v5.6: retention-снимок из того же ответа (нового запроса не нужно).
      const retentionSnapshot = res.retention ?? null;
      if (retentionSnapshot) setRetention(retentionSnapshot);
      // v6.8: сводка сюжета приходит тем же ответом.
      if (res.story) setStory(res.story);

      // v5.6: приглашённый реально начал играть (онбординг закрыт) — событие
      // уходит один раз за сессию. Новых запросов не появляется: track() сам
      // отправляет POST /api/track и глушит ошибки.
      if (adjustedPlayer.stats.onboardingV2Completed === true || !isOnboardingV2Enabled()) {
        trackReferralFirstSession(adjustedPlayer);
      }

      // v5.6: приоритет у retention-копилки — это реальный claim, а не
      // «показали и забыли». Модал скрыт, пока активен гейт онбординга:
      // новичок сначала проходит первые шаги, иначе два оверлея конфликтуют.
      const pendingOffline = retentionSnapshot?.enabled ? retentionSnapshot.pendingOffline?.data ?? 0 : 0;
      const onboardingGateActive =
        isOnboardingV2Enabled() && adjustedPlayer.stats.onboardingV2Completed !== true;

      if (showOfflineModal && pendingOffline >= RETENTION_OFFLINE_MIN_CLAIM_DATA && !onboardingGateActive) {
        setOfflineModalEarned(pendingOffline);
        setOfflineModalTaps(0);
        setOfflineModalRetention(true);
      } else if (showOfflineModal && res.offlineEarned && res.offlineEarned >= RETENTION_OFFLINE_MIN_CLAIM_DATA) {
        // Легаси-копилка v3.2 (короткие отсутствия): показываем как раньше.
        setOfflineModalEarned(res.offlineEarned);
        setOfflineModalTaps(res.offlineTaps ?? 0);
        setOfflineModalRetention(false);
      }
      const missionResults = (res.alerts ?? []).filter(isMissionOutcomeAlert);
      if (missionResults.length > 0) {
        setMissionHistory((prev) => {
          const seen = new Set<string>();
          return [...missionResults].reverse().concat(prev).filter((alert) => {
            if (seen.has(alert.id)) return false;
            seen.add(alert.id);
            return true;
          }).slice(0, 5);
        });
      }
      pushAlerts(res.alerts);
    },
    [pushAlerts]
  );

  // ==========================================================================
  // Batch-отправка кликов на /api/click (v3.1)
  // --------------------------------------------------------------------------
  // Было: пачка каждые 10 кликов или 5 секунд, а при ошибке счётчик обнулялся —
  // быстрый тап упирался в rate-limit и клики терялись с тостом «Слишком много
  // запросов». Стало: пачка до 20 кликов, не чаще раза в 300 мс, а при 429/сети
  // клики возвращаются в очередь и досылаются молча, с экспоненциальным откатом.
  // ==========================================================================
  const flushClicksRef = useRef<(force?: boolean) => Promise<void>>(async () => {});

  const scheduleFlush = useCallback((delayMs: number) => {
    if (flushTimerRef.current) return;
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      void flushClicksRef.current(true);
    }, Math.max(120, delayMs));
  }, []);

  const flushClicks = useCallback(
    async (force = false) => {
      if (flushingRef.current || pendingClicksRef.current <= 0) return;

      const now = Date.now();
      const earliest = Math.max(lastFlushAtRef.current + CLICK_MIN_GAP_MS, backoffUntilRef.current);
      if (!force && now < earliest) {
        scheduleFlush(earliest - now);
        return;
      }

      if (flushTimerRef.current) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }

      const countToSend = Math.min(pendingClicksRef.current, CLICK_MAX_BATCH);
      pendingClicksRef.current -= countToSend;
      flushingRef.current = true;
      lastFlushAtRef.current = now;

      const request = gameApi.clickBatch(countToSend);
      inflightClickRef.current = request;
      try {
        const res = await request;
        // Anti-cheat может принять только часть пачки. Возвращаем остаток,
        // иначе быстрый тап теряется и серверный прогресс отстаёт от экрана.
        const applied = Math.max(0, Math.min(countToSend, res.appliedClicks ?? countToSend));
        const leftover = countToSend - applied;
        if (leftover > 0) {
          pendingClicksRef.current = Math.min(pendingClicksRef.current + leftover, CLICK_QUEUE_LIMIT);
        }
        applyServerSync(res);
      } catch (err) {
        const status = err instanceof ApiError ? err.status : 0;
        const retryAfterMs = err instanceof ApiError && err.retryAfterSec > 0 ? err.retryAfterSec * 1000 : 0;

        if (status === 400 || status === 403) {
          // Некорректный запрос — повторять бессмысленно, но и клики не выкидываем.
          pendingClicksRef.current = 0;
          // Откатываем локальный прогресс к серверному, если пачка была
          // отвергнута окончательно (например, из-за lockdown/авторизации).
          void gameApi
            .init()
            .then((res) => applyServerSync(res))
            .catch(() => {});
          pushClientAlert({
            type: 'warning',
            title: 'Синхронизация',
            message: err instanceof Error ? err.message : 'Ошибка отправки кликов',
          });
        } else {
          // 429 / сеть / 5xx: возвращаем клики в очередь и досылаем без шума.
          pendingClicksRef.current = Math.min(pendingClicksRef.current + countToSend, CLICK_QUEUE_LIMIT);
          backoffUntilRef.current = Date.now() + Math.max(600, retryAfterMs + 250);
        }
      } finally {
        flushingRef.current = false;
        inflightClickRef.current = null;
        if (pendingClicksRef.current > 0) {
          scheduleFlush(CLICK_MIN_GAP_MS);
        }
      }
    },
    [applyServerSync, pushClientAlert, scheduleFlush]
  );

  useEffect(() => {
    flushClicksRef.current = flushClicks;
  }, [flushClicks]);

  // Первичная загрузка профиля игрока. Ошибка не должна оставлять пустой экран:
  // пользователь получает понятный экран повтора, а не бесконечное ощущение
  // «игра зависла».
  /**
   * v2.2: ошибки, которые раньше уходили только в UI-алерт и терялись.
   *
   * До этого `client_error` был равен нулю за всё время: `retryInit` и `runAction`
   * перехватывали исключение, показывали «Ошибка подключения» и молчали. Теперь
   * такой отказ долетает до /api/track тем же путём, что и необработанные ошибки.
   *
   * Штатные отказы 4xx (нет Data, занят слот, цель не готова) НЕ отправляем:
   * это нормальный диалог игрока с правилами, а не дефект клиента. Иначе шум
   * съел бы потолок в 20 ошибок за сессию и утопил настоящие падения.
   */
  const reportCaughtError = useCallback((context: string, err: unknown): void => {
    if (err instanceof ApiError) {
      const status = Number(err.status) || 0;
      if (status >= 400 && status < 500) return;
    }
    const message = err instanceof Error ? err.message : String(err);
    reportClientError({
      kind: 'error',
      // Контекст в сообщении разделяет каналы: init/profile/apply, action:<key>.
      message: `${context}: ${message}`.slice(0, 300),
      url: typeof window === 'undefined' ? '' : window.location.href,
      line: 0,
      column: 0,
      stack: err instanceof Error ? err.stack ?? '' : '',
    });
  }, []);

  const retryInit = useCallback((): Promise<void> => {
    // React StrictMode и двойной tap по кнопке retry не должны запускать два
    // параллельных /api/init для одного и того же игрока.
    if (initInFlightRef.current) return initInFlightRef.current;

    const request = (async () => {
      setLoading(true);
      setInitError(null);
      // Стадия нужна телеметрии: падение профиля, самого /api/init и применение
      // синка — три разные причины, и в отчёте их нельзя смешивать.
      let stage: 'profile' | 'init' | 'apply' = 'profile';
      try {
        // Профиль (и ленивый чанк SDK Telegram) готовим до первого запроса:
        // сервер должен получить подписанный initData, а не гостя.
        setTgProfile(await initTelegramProfile());
        stage = 'init';
        const res = await gameApi.init();
        setAlerts([]);
        stage = 'apply';
        applyServerSync(res, true);
        // Воронка: профиль реально загрузился (а не «крутится спиннер»).
        trackFunnel('init_ok', {
          level: res.player.derived.level,
          storage: res.storageMode,
          fresh: res.player.totalClicks === 0 && res.player.totalMissions === 0,
        });
      } catch (err) {
        reportCaughtError(`init:${stage}`, err);
        const message = err instanceof Error ? err.message : 'Не удалось загрузить профиль';
        setInitError(message);
        pushClientAlert({
          type: 'warning',
          title: 'Ошибка подключения',
          message,
        });
      } finally {
        setLoading(false);
      }
    })();

    initInFlightRef.current = request;
    request.then(
      () => {
        if (initInFlightRef.current === request) initInFlightRef.current = null;
      },
      () => {
        if (initInFlightRef.current === request) initInFlightRef.current = null;
      }
    );
    return request;
  }, [applyServerSync, pushClientAlert, reportCaughtError]);

  useEffect(() => {
    void retryInit();
  }, [retryInit]);

  // Живой секундный тик на клиенте: плавный прирост Data/hour, реген Energy по shared-модели и обновление таймеров
  const energyTickCounter = useRef(0);
  useEffect(() => {
    const interval = window.setInterval(() => {
      // A hidden Telegram WebView is already throttled by the browser. Avoid
      // producing React work every second in the background; the visibility
      // handler below performs a server sync after a long absence.
      if (document.visibilityState !== 'visible') return;

      const t = Date.now();
      setNowMs(t);
      energyTickCounter.current += 1;

      setPlayer((prev) => {
        if (!prev) return prev;
        const perSec = prev.derived.dataPerHour / 3600;
        const regenGain = energyTickCounter.current % ENERGY_REGEN_SECONDS === 0 ? 1 : 0;
        const nextEnergy = Math.min(prev.derived.maxEnergy, prev.energy + regenGain);
        const clearedLock =
          prev.clickBlockedUntil && new Date(prev.clickBlockedUntil).getTime() <= t
            ? null
            : prev.clickBlockedUntil;

        return {
          ...prev,
          data: Math.round((prev.data + perSec) * 10) / 10,
          energy: nextEnergy,
          clickBlockedUntil: clearedLock,
        };
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, []);

  // Периодическая сверка пассивного дохода с сервером раз в 30 сек и при скрытии вкладки
  useEffect(() => {
    const syncInterval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (pendingClicksRef.current > 0) {
        void flushClicks();
      } else {
        void gameApi.init().then((res) => applyServerSync(res, false)).catch(() => {});
      }
    }, 30000);

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        // Уходим с экрана — досылаем очередь немедленно, не дожидаясь паузы.
        if (pendingClicksRef.current > 0) void flushClicks(true);
        return;
      }
      // Вернулись после долгой паузы — сразу подтягиваем копилку и показываем «пока вас не было»
      if (hiddenAtRef.current > 0 && Date.now() - hiddenAtRef.current >= 60_000) {
        hiddenAtRef.current = 0;
        void gameApi
          .init()
          .then((res) => applyServerSync(res, true))
          .catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(syncInterval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [applyServerSync, flushClicks]);

  const lockdownRemainingSec = useMemo(() => {
    if (!player?.clickBlockedUntil) return 0;
    return Math.max(0, Math.ceil((new Date(player.clickBlockedUntil).getTime() - nowMs) / 1000));
  }, [player?.clickBlockedUntil, nowMs]);

  const tapHack = useCallback((): boolean => {
    if (!player) return false;
    if (lockdownRemainingSec > 0) {
      cyberSound.playAlarm();
      triggerHapticNotification('error');
      return false;
    }
    if (player.energy <= 0) {
      triggerHapticNotification('warning');
      return false;
    }

    cyberSound.playClick();
    triggerHapticImpact('light');
    lastActivityAtRef.current = Date.now();
    idleReportedRef.current = false;

    pendingClicksRef.current += 1;

    setPlayer((prev) => {
      if (!prev || prev.energy <= 0) return prev;
      return {
        ...prev,
        data: Math.round((prev.data + prev.derived.clickPower * tapDataBoost(prev)) * 10) / 10,
        energy: Math.max(0, prev.energy - 1),
        totalClicks: prev.totalClicks + 1,
        stats: incrementOptimisticTapProgress(prev.stats),
      };
    });

    if (pendingClicksRef.current >= CLICK_MAX_BATCH) {
      void flushClicks();
    } else {
      scheduleFlush(CLICK_FLUSH_DELAY_MS);
    }

    // Воронка: первый успешный тап. v5.5 — под флагом мира этот шаг заменён
    // на first_move («вышел в город»): тап стал опциональным, и считать
    // воронку по нему больше нельзя. При WORLD_V2=false остаётся first_tap,
    // поэтому старые отчёты и индекс uq_client_events_funnel_once не ломаются.
    if (!isWorldV2Enabled()) {
      trackFunnel('first_tap', { clickPower: player.derived.clickPower, level: player.derived.level });
    }

    return true;
  }, [flushClicks, scheduleFlush, lockdownRemainingSec, player]);

  /**
   * v3.3 — быстрые покупки без гонки.
   *
   * Раньше «досылание» кликов и сама покупка были двумя отдельными запросами,
   * и если пачка кликов уже летела, покупка обгоняла её — сервер видел старый
   * баланс и отвечал «Недостаточно Data», хотя на экране деньги были.
   *
   * Теперь остаток неотправленных кликов прикладывается к самой покупке
   * (`clicks` в теле запроса), а сервер обрабатывает запросы игрока строго по
   * очереди (withPlayerLock) и применяет этот хвост ДО проверки цены.
   *
   * v3.5: убрано ожидание летящей пачки (было «до 1.5 секунды» тишины после
   * вибрации — именно из-за него покупка ощущалась как «нажал и ничего не
   * происходит»). Ждать не нужно: порядок обеспечивает серверная блокировка,
   * а хвост кликов едет в том же запросе.
   */
  const runAction = useCallback(
    (
      key: string,
      fn: (clicks: number) => Promise<ApiSyncResponse>,
      playUpgradeTone = false,
      vibrate: 'none' | 'light' = 'none',
      hooks?: ActionResultHooks
    ): Promise<void> => {
      // Один и тот же action не должен дважды попасть в очередь (double tap,
      // повторный клик по кнопке или быстрый ререндер не создают дубль).
      if (queuedActionKeysRef.current.has(key)) return Promise.resolve();
      queuedActionKeysRef.current.add(key);

      const execute = async (): Promise<void> => {
        // Если прямо сейчас летит пачка кликов, сначала дождёмся её ответа.
        // Иначе более быстрый action мог получить старый серверный snapshot.
        if (inflightClickRef.current) {
          try {
            await inflightClickRef.current;
          } catch {
            // flushClicks уже вернул клики в очередь при сетевой ошибке.
          }
        }

        if (vibrate === 'light') triggerHapticImpact('light');
        busyKeyRef.current = key;
        setBusyKey(key);

        const clicksToSend = Math.max(0, pendingClicksRef.current);
        if (clicksToSend > 0) pendingClicksRef.current -= clicksToSend;

        try {
          const res = await fn(clicksToSend);
          if (playUpgradeTone) {
            cyberSound.playUpgrade();
            triggerHapticImpact('medium');
          }
          if (key.startsWith('card:') || key.startsWith('base:') || key.startsWith('pet:buy:')) {
            lastBuyAtRef.current = Date.now();
            freezeReportedRef.current = false;
          }
          // Сервер мог зачесть не все клики (античит/энергия) — остаток вернём в очередь.
          const applied = res.appliedClicks ?? clicksToSend;
          const leftover = clicksToSend - applied;
          if (leftover > 0) {
            pendingClicksRef.current = Math.min(pendingClicksRef.current + leftover, CLICK_QUEUE_LIMIT);
            scheduleFlush(CLICK_MIN_GAP_MS);
          }
          applyServerSync(res);
          runActionHook(hooks?.onSuccess, res);
        } catch (err) {
          reportCaughtError(`action:${key}`, err);
          if (clicksToSend > 0) {
            // Сервер отвечает ошибкой уже ПОСЛЕ того, как зафиксировал хвост кликов,
            // поэтому повторять их нельзя — иначе начислим дважды. Возвращаем в очередь
            // только при сетевом сбое, когда запрос мог вообще не дойти.
            if (!(err instanceof ApiError)) {
              pendingClicksRef.current = Math.min(pendingClicksRef.current + clicksToSend, CLICK_QUEUE_LIMIT);
              scheduleFlush(900);
            }
          }
          // В любом случае подтягиваем правду с сервера: баланс не должен «врать».
          void gameApi
            .init()
            .then((res) => applyServerSync(res))
            .catch(() => {});
          pushClientAlert({
            type: 'warning',
            title: 'Операция отклонена',
            message: err instanceof Error ? err.message : 'Ошибка запроса',
          });
          runActionHook(hooks?.onError, err);
        } finally {
          busyKeyRef.current = null;
          setBusyKey(null);
        }
      };

      // Очередь восстанавливается даже если неожиданный runtime-ошибочный action
      // случится вне обычного API catch — один сбой не блокирует все следующие.
      const task = actionQueueRef.current.then(execute, execute);
      actionQueueRef.current = task.catch(() => undefined);
      task.then(
        () => queuedActionKeysRef.current.delete(key),
        () => queuedActionKeysRef.current.delete(key)
      );
      return task;
    },
    [applyServerSync, pushClientAlert, scheduleFlush, reportCaughtError]
  );

  /**
   * v3.5 — мгновенный отклик на покупку карточки.
   *
   * Раньше экран менялся только после ответа сервера: игрок жал кнопку, получал
   * вибрацию и... тишину. Теперь цену считаем тем же shared-кодом, что и сервер
   * (getCardPrice), и сразу показываем результат локально, а ответ сервера его
   * подтверждает или откатывает (если сервер откажет — catch в runAction
   * перезапрашивает правду через /api/init).
   *
   * Это ТОЛЬКО визуальный слой: баланс, цены и лимиты по-прежнему считает сервер,
   * поэтому накрутить данные через DevTools нельзя.
   */
  const applyOptimisticCard = useCallback((cardKey: string) => {
    setPlayer((prev) => {
      if (!prev) return prev;
      const card = CARDS_CONFIG.find((c) => c.key === cardKey);
      if (!card) return prev;
      const level = prev.cards[cardKey] ?? 0;
      if (level >= getMaxCardLevel(prev.cardTier)) return prev;
      const price = getCardPrice(
        card,
        level,
        prev.derived.totalCardLevels,
        prev.derived.cardPriceDiscountPct,
        prev.derived.level
      );
      // Не хватает — не рисуем фантазию, сервер всё равно откажет.
      if (prev.data < price) return prev;
      return {
        ...prev,
        data: prev.data - price,
        cards: { ...prev.cards, [cardKey]: level + 1 },
      };
    });
  }, []);

  const buyCard = useCallback(
    (cardKey: string) => {
      // «Первое улучшение» считаем до оптимистичного апдейта: если карточек ещё нет,
      // именно эта покупка — первая в жизни аккаунта.
      const isFirstUpgrade = (player?.derived.totalCardLevels ?? 0) === 0;
      applyOptimisticCard(cardKey);
      return runAction(
        `card:${cardKey}`,
        async (clicks) => {
          const res = await gameApi.buyCard(cardKey, clicks);
          // Пишем только после подтверждения сервером: отказ не должен врать воронке.
          if (isFirstUpgrade) {
            trackFunnel('first_upgrade', {
              cardKey,
              totalCardLevels: res.player.derived.totalCardLevels,
            });
          }
          return res;
        },
        true,
        'light'
      );
    },
    [applyOptimisticCard, player?.derived.totalCardLevels, runAction]
  );

  const setModuleEnabled = useCallback(
    (cardKey: string, enabled: boolean) =>
      runAction(`module:${cardKey}`, (clicks) => gameApi.setModuleEnabled(cardKey, enabled, clicks)),
    [runAction]
  );

  const startMission = useCallback(
    (missionKey: string) => {
      // Первый запуск миссии = ни одной активной и ни одной завершённой ранее.
      const isFirstMission = (player?.activeMissions.length ?? 0) === 0 && (player?.totalMissions ?? 0) === 0;
      return runAction(
        `mission:start:${missionKey}`,
        async (clicks) => {
          const res = await gameApi.missionAction('start', { missionKey }, clicks);
          if (isFirstMission) {
            trackFunnel('first_mission_start', { missionKey, level: res.player.derived.level });
          }
          return res;
        },
        true,
        'light'
      );
    },
    [runAction, player?.activeMissions.length, player?.totalMissions]
  );

  const claimMission = useCallback(
    (missionId: string) =>
      runAction(`mission:claim:${missionId}`, (clicks) =>
        gameApi.missionAction('claim', { missionId }, clicks)
      ),
    [runAction]
  );

  const skipMission = useCallback(
    (missionId: string) =>
      runAction(`mission:skip:${missionId}`, (clicks) =>
        gameApi.missionAction('skip', { missionId }, clicks),
        true,
        'light'
      ),
    [runAction]
  );

  const refreshMissions = useCallback(
    // Скан — фоновое обновление списка, не «покупка»: без лишнего звука и вибрации.
    () => runAction('mission:refresh', (clicks) => gameApi.missionAction('refresh', undefined, clicks), false, 'none'),
    [runAction]
  );

  // ==========================================================================
  // v5.7 (GAMEPLAY_V3): авто-сбор завершённых контрактов.
  // --------------------------------------------------------------------------
  // Игрок возвращается в игру через 5 минут и не должен искать кнопку: init уже
  // знает, что таймер истёк, и клиент сразу забирает награду тем же
  // идемпотентным /api/missions {action:'claim'}. Сервер по-прежнему проверяет
  // finish_at: ранний сбор отклоняется, поэтому «авто» ничего не ломает в
  // анти-чите. Каждая миссия пробуется ровно один раз за сессию — иначе
  // отклонённая заявка превратилась бы в бесконечный цикл запросов.
  // ==========================================================================
  const autoClaimedRef = useRef<Set<string>>(new Set());
  const autoClaimBusyRef = useRef(false);

  useEffect(() => {
    if (!isGameplayV3Enabled() || !player || loading) return;
    const candidate = player.activeMissions.find(
      (mission) => isContractReady(mission.finishAt, nowMs) && !autoClaimedRef.current.has(mission.id)
    );
    if (!candidate || autoClaimBusyRef.current) return;
    autoClaimedRef.current.add(candidate.id);
    autoClaimBusyRef.current = true;
    void claimMission(candidate.id).finally(() => {
      autoClaimBusyRef.current = false;
    });
  }, [player, nowMs, loading, claimMission]);

  const hireNpc = useCallback(
    (npcKey: string) => runAction(`hire:${npcKey}`, (clicks) => gameApi.hireNpc(npcKey, clicks), true, 'light'),
    [runAction]
  );

  const unlockTier = useCallback(
    () => runAction('tier', (clicks) => gameApi.unlockTier(clicks), true, 'light'),
    [runAction]
  );

  const buyBaseUpgrade = useCallback(
    (upgradeKey: string) =>
      runAction(`base:${upgradeKey}`, (clicks) => gameApi.buyBaseUpgrade(upgradeKey, clicks), true, 'light'),
    [runAction]
  );

  const petAction = useCallback(
    (action: 'buy' | 'feed', petKey: string) =>
      runAction(`pet:${action}:${petKey}`, (clicks) => gameApi.petAction(action, petKey, clicks), true, 'light'),
    [runAction]
  );

  // Телеметрия для «неочевидных» достижений: fire-and-forget, без блокировки UI
  const trackEvent = useCallback((event: string, value?: number) => {
    void gameApi
      .track(event, value)
      .then((res) => {
        if (res.alerts && res.alerts.length > 0) {
          setAlerts([res.alerts[0]]);
        }
      })
      .catch(() => {
        // молча игнорируем: телеметрия не должна мешать игре
      });
  }, []);

  const claimDailyBonus = useCallback(
    () => runAction('daily', (clicks) => gameApi.claimDaily(clicks), true, 'light'),
    [runAction]
  );

  const resolveDailyIncident = useCallback(
    (choiceKey: string) =>
      runAction(
        `daily-incident:${choiceKey}`,
        (clicks) => gameApi.resolveDailyIncident(choiceKey, clicks),
        true,
        'light'
      ),
    [runAction]
  );

  /**
   * Обёртка над runAction для заборов наград: сначала помечаем claimId готовым
   * (оптимистичный UI), затем ждём сервер. Если запрос упал — снимаем метку,
   * карточка возвращается в «Готово к забору» без перезагрузки экрана.
   */
  const runClaim = useCallback(
    async (
      claimId: string,
      key: string,
      fn: (clicks: number) => Promise<ApiSyncResponse>,
      hooks?: ActionResultHooks
    ): Promise<void> => {
      setPendingClaims((prev) => {
        if (prev.has(claimId)) return prev;
        const next = new Set(prev);
        next.add(claimId);
        return next;
      });
      try {
        await runAction(key, fn, true, 'light', hooks);
      } finally {
        setPendingClaims((prev) => {
          if (!prev.has(claimId)) return prev;
          const next = new Set(prev);
          next.delete(claimId);
          return next;
        });
      }
    },
    [runAction]
  );

  const claimDailyTask = useCallback(
    (taskKey: string) =>
      runClaim(`daily:${taskKey}`, `daily-task:claim:${taskKey}`, (clicks) =>
        gameApi.claimDailyTask(taskKey, clicks)
      ),
    [runClaim]
  );

  /**
   * v1.6: сбор цели дня. Индекс, а не ключ — доска приходит с сервера, и
   * клиент не может «придумать» цель, которой нет в сегодняшней тройке.
   */
  const claimDailyGoal = useCallback(
    (goalIndex: number) =>
      runClaim(`daily-goal:${goalIndex}`, `daily-goal:claim:${goalIndex}`, (clicks) =>
        gameApi.claimDailyGoal(goalIndex, clicks)
      ),
    [runClaim]
  );

  /**
   * v2.0: сбор недельной цели. Ключ дедупликации отделён от дневного, чтобы
   * «Забрать» на недельной карточке не блокировало дневную с тем же индексом.
   */
  const claimWeeklyGoal = useCallback(
    (goalIndex: number) =>
      runClaim(
        `weekly-goal:${goalIndex}`,
        `weekly-goal:claim:${goalIndex}`,
        (clicks) => gameApi.claimWeeklyGoal(goalIndex, clicks),
        {
          // v2.1: телеметрия воронки недели. Событие уходит ТОЛЬКО после ответа
          // сервера — «claimed» в отчёте значит реально начисленную награду, а
          // отказ несёт код цели и код причины (NOT_READY / ALREADY_CLAIMED …).
          onSuccess: (res) =>
            markWeeklyGoalClaimed({
              goalIndex,
              week: res.player.stats.weeklyGoals?.weekKey ?? getGameWeekKey(),
              level: res.player.derived.level,
              done: res.player.stats.weeklyGoalsDone ?? 0,
            }),
          onError: (err) => markWeeklyGoalClaimFailed({ goalIndex, week: getGameWeekKey(), error: err }),
        }
      ),
    [runClaim]
  );

  /**
   * Взлому нужен ответ сервера (seed сессии и подтверждённый итог), а обычный
   * runAction возвращает только void. Это отдельный минимальный путь с той же
   * дисциплиной: дедупликация по ключу, busyKey, применение синка и алерт при
   * отказе. Очередь кликов не нужна — старт и финиш запускаются кнопкой.
   */
  const runHackRequest = useCallback(
    async (
      key: string,
      fn: (clicks: number) => Promise<ApiSyncResponse>
    ): Promise<ApiSyncResponse | null> => {
      if (queuedActionKeysRef.current.has(key)) return null;
      queuedActionKeysRef.current.add(key);
      busyKeyRef.current = key;
      setBusyKey(key);
      const clicksToSend = Math.max(0, pendingClicksRef.current);
      if (clicksToSend > 0) pendingClicksRef.current -= clicksToSend;
      try {
        const res = await fn(clicksToSend);
        applyServerSync(res);
        return res;
      } catch (err) {
        reportCaughtError(`hack:${key}`, err);
        pushClientAlert({
          type: 'warning',
          title: 'Взлом отклонён',
          message: err instanceof Error ? err.message : 'Ошибка запроса',
        });
        return null;
      } finally {
        queuedActionKeysRef.current.delete(key);
        busyKeyRef.current = null;
        setBusyKey(null);
      }
    },
    [applyServerSync, pushClientAlert, reportCaughtError]
  );

  const activateLollipop = useCallback(
    () => runAction('lollipop:activate', (clicks) => gameApi.activateLollipop(clicks), true, 'light'),
    [runAction]
  );

  const startHack = useCallback(
    async (difficulty: string): Promise<HackSessionState | null> => {
      const res = await runHackRequest(`hack:start:${difficulty}`, (clicks) =>
        gameApi.startHack(difficulty, clicks)
      );
      return (res?.player?.stats?.hackSession as HackSessionState | undefined) ?? null;
    },
    [runHackRequest]
  );

  const finishHack = useCallback(
    async (
      sessionId: string,
      safeHits: number,
      trapHits: number
    ): Promise<HackSessionState | null> => {
      const res = await runHackRequest(`hack:finish:${sessionId}`, (clicks) =>
        gameApi.finishHack(sessionId, safeHits, trapHits, clicks)
      );
      return (res?.player?.stats?.hackSession as HackSessionState | undefined) ?? null;
    },
    [runHackRequest]
  );

  const claimContract = useCallback(
    (contractId: string) =>
      runClaim(`contract:${contractId}`, `contract:claim:${contractId}`, (clicks) =>
        gameApi.claimContract(contractId, clicks)
      ),
    [runClaim]
  );

  const claimSeasonEvent = useCallback(
    (action: 'claim_participation' | 'claim_mastery') =>
      runClaim(`season:${action}`, `season-event:${action}`, (clicks) =>
        gameApi.claimSeasonEvent(action, clicks)
      ),
    [runClaim]
  );

  const buyOrEquipSkin = useCallback(
    (skinKey: string) =>
      runAction(`skin:${skinKey}`, (clicks) => gameApi.skinAction('buy_or_equip', skinKey, clicks), true, 'light'),
    [runAction]
  );

  const buyOrEquipProfileFrame = useCallback(
    (frameKey: string) =>
      runAction(
        `profile-frame:${frameKey}`,
        (clicks) => gameApi.profileFrameAction(frameKey, clicks),
        true,
        'light'
      ),
    [runAction]
  );

  const setInventoryVisibility = useCallback(
    (itemKey: string, visible: boolean) =>
      runAction(
        `inventory:${itemKey}:${visible ? 'show' : 'hide'}`,
        (clicks) => gameApi.inventoryVisibility(itemKey, visible, clicks),
        false,
        'light'
      ),
    [runAction]
  );



  const setBaseTheme = useCallback(
    (key: BaseThemeKey) =>
      runAction(`theme:${key}`, (clicks) => gameApi.skinAction('set_theme', key, clicks), true, 'light'),
    [runAction]
  );

  // v4.1: фон — такая же косметика, как тема: бесплатная, без бонусов к тапу.
  const setDeskBackdrop = useCallback(
    (key: string) =>
      runAction(`backdrop:${key}`, (clicks) => gameApi.skinAction('set_backdrop', key, clicks), true, 'light'),
    [runAction]
  );

  /**
   * v5.5: переезд в другую локацию. Сервер сам проверяет уровень и пересобирает
   * витрину миссий; клиент лишь отправляет ключ и обновляет состояние из ответа.
   */
  const setLocation = useCallback(
    (locationId: string) =>
      runAction(
        `location:${locationId}`,
        (clicks) => gameApi.setLocation(locationId, clicks),
        true,
        'light'
      ),
    [runAction]
  );

  /**
   * v6.8: награда за шаг сюжета. Ключ busy-состояния включает id шага, поэтому
   * две кнопки подряд не блокируют друг друга, а двойной тап по одной — да.
   */
  const claimStoryStep = useCallback(
    (stepId: string) =>
      runAction(`story:${stepId}`, (clicks) => gameApi.storyClaim(stepId, clicks), true, 'light'),
    [runAction]
  );

  const clearHeatLockdown = useCallback(
    () => runAction('clear_lockdown', (clicks) => gameApi.skinAction('clear_lockdown', undefined, clicks), true, 'light'),
    [runAction]
  );

  const triggerPrestige = useCallback(
    () => runAction('prestige', (clicks) => gameApi.prestige(clicks), true, 'light'),
    [runAction]
  );

  const refreshLeaderboard = useCallback(
    async (sort?: LeaderboardSort) => {
      const metric: LeaderboardSort = sort ?? leaderboardSort;
      try {
        const res = await gameApi.leaderboard(metric);
        setLeaderboard(res.entries);
        setLeaderboardSelf(res.me ?? null);
        if (res.sort !== leaderboardSort) setLeaderboardSort(res.sort);
      } catch {
        // ignore background error
      }
    },
    [leaderboardSort]
  );

  const updateDemoName = useCallback(
    async (newName: string) => {
      renameDemoIdentity(newName);
      setTgProfile(peekTelegramProfile());
      const res = await gameApi.init();
      applyServerSync(res);
    },
    [applyServerSync]
  );

  const toggleSound = useCallback(() => {
    const muted = cyberSound.toggleMute();
    setSoundMuted(muted);
  }, []);

  /**
   * v5.6: «Забрать» в welcome-back модале. Для retention-копилки это реальный
   * серверный claim_offline (идемпотентный), для легаси-модалки — просто закрыть.
   */
  const claimOffline = useCallback(async () => {
    try {
      const res = await gameApi.retentionAction('claim_offline');
      // Модал закрываем ДО применения синка и не даём ему воскреснуть:
      // pendingOffline в ответе уже null, а showOfflineModal=false гарантирует,
      // что подложка не вернётся без карточки.
      applyServerSync(res, false);
      setOfflineModalEarned(null);
      setOfflineModalTaps(0);
      setOfflineModalRetention(false);
    } catch (err) {
      reportCaughtError('offline:claim', err);
      pushClientAlert({
        type: 'warning',
        title: 'Не удалось забрать оффлайн',
        message: err instanceof Error ? err.message : 'Попробуй ещё раз чуть позже.',
      });
    }
  }, [applyServerSync, pushClientAlert, reportCaughtError]);

  const dismissOfflineModal = useCallback(() => {
    const wasRetention = offlineModalRetention;
    setOfflineModalEarned(null);
    setOfflineModalTaps(0);
    setOfflineModalRetention(false);
    if (wasRetention) void claimOffline();
  }, [claimOffline, offlineModalRetention]);

  const setReminderOptIn = useCallback(
    async (value: boolean) => {
      try {
        const res = await gameApi.retentionAction('reminder_opt_in', value);
        applyServerSync(res, false);
      } catch (err) {
        reportCaughtError('retention:reminder', err);
        pushClientAlert({
          type: 'warning',
          title: 'Настройка не сохранилась',
          message: err instanceof Error ? err.message : 'Попробуй ещё раз.',
        });
      }
    },
    [applyServerSync, pushClientAlert, reportCaughtError]
  );

  // v1.7: палитра берётся из активной ТЕМЫ (stats.themeId), а скин стола —
  // отдельный слой сцены. Тема — единая точка правды для цвета и характера UI.
  useEffect(() => {
    const theme = getTheme(player?.stats.themeId).rendering;
    const root = document.documentElement.style;
    root.setProperty('--cyber-cyan', theme.palette.cyan);
    root.setProperty('--cyber-magenta', theme.palette.magenta);
    root.setProperty('--cyber-green', theme.palette.green);
    root.setProperty('--cyber-purple', theme.palette.purple);
    root.setProperty('--cyber-bg', theme.palette.bg);
    root.setProperty('--cyber-panel', theme.palette.panel);
    root.setProperty('--cyber-panel-deep', theme.palette.panelDeep);
    // v5.0: характер темы — не только цвет, но и «воздух».
    // У тёплой «Сан-Мираж» нет скан-линий и сетки, у «Неон-Сити» есть.
    root.setProperty('--ui-success', theme.ui.successHex);
    root.setProperty('--ui-success-rgb', hexToRgbTriplet(theme.ui.successHex));
    root.setProperty('--ui-purple', theme.palette.purple);
    root.setProperty('--ui-purple-rgb', hexToRgbTriplet(theme.palette.purple));
    root.setProperty('--ui-on-primary', theme.palette.onPrimary ?? 'var(--ui-on-primary)');
    root.setProperty('--ui-text-muted', theme.palette.textMuted);
    root.setProperty('--scanline-opacity', theme.ui.scanlines === false ? '0' : '1');
    root.setProperty('--ui-grid-opacity', theme.ui.scanlines === false ? '0' : '1');
    const glow = theme.ui.backgroundGlow ?? [theme.palette.cyan, theme.palette.magenta];
    root.setProperty('--ui-glow-1', hexToRgbTriplet(glow[0]));
    root.setProperty('--ui-glow-2', hexToRgbTriplet(glow[1]));
    document.body.dataset.theme = theme.key;
  }, [player?.stats.themeId]);

  // v3.6.5: скин интерфейса наконец красит интерфейс.
  // До этого палитра бралась только из базовой темы, и Amber Panels с друзьями
  // не делали НИЧЕГО: их фильтр применялся к арту стола в DeskScene.
  // Теперь UI-скин выставляет свои токены хрома, а сцена остаётся нетронутой.
  useEffect(() => {
    const theme = getTheme(player?.stats.themeId).rendering;
    const equipped = resolveEquippedSkins({
      equippedSkin: player?.equippedSkin,
      stats: player?.stats,
    });
    const uiSkin = equipped.ui;
    const root = document.documentElement.style;
    const accent = uiSkin?.uiTokens?.accent ?? theme.palette.cyan;
    const accent2 = uiSkin?.uiTokens?.accent2 ?? theme.palette.magenta;
    const panel = uiSkin?.uiTokens?.panel ?? theme.palette.panel;
    const panelDeep = uiSkin?.uiTokens?.panel ?? theme.palette.panelDeep;
    root.setProperty('--ui-primary', accent);
    root.setProperty('--ui-primary-rgb', hexToRgbTriplet(accent));
    root.setProperty('--ui-secondary', accent2);
    root.setProperty('--ui-secondary-rgb', hexToRgbTriplet(accent2));
    root.setProperty('--ui-panel', panel);
    root.setProperty('--ui-panel-rgb', hexToRgbTriplet(panel));
    root.setProperty('--ui-panel-deep', panelDeep);
    root.setProperty('--ui-panel-deep-rgb', hexToRgbTriplet(panelDeep));
    root.setProperty('--ui-text', uiSkin?.uiTokens?.text ?? theme.palette.text);
    // Тёплый текст-подпись тоже подстраивается под тему, иначе на коричневых
    // панелях серо-голубой muted выглядит как деталь из другой игры.
    if (!uiSkin) {
      root.setProperty('--ui-text-muted', theme.palette.textMuted);
    }
    if (uiSkin) {
      document.body.dataset.uiSkin = uiSkin.key;
    } else {
      delete document.body.dataset.uiSkin;
    }
  }, [player?.stats.baseTheme, player?.stats.equippedUi, player?.equippedSkin]);

  // ==========================================================================
  // АВТО-ТЕЛЕМЕТРИЯ ДЛЯ «НЕОЧЕВИДНЫХ» ДОСТИЖЕНИЙ
  // Сообщаем серверу только безопасные факты (вкладка, глава Академии, время суток).
  // ==========================================================================
  const location = useLocation();
  const lastActivityAtRef = useRef<number>(Date.now());
  const lastBuyAtRef = useRef<number>(Date.now());
  const idleReportedRef = useRef<boolean>(false);
  const freezeReportedRef = useRef<boolean>(false);
  const sessionStartRef = useRef<number>(Date.now());

  // ==========================================================================
  // v3.5 — ВАЖНО ПРО ЛАГИ ТАПА
  // --------------------------------------------------------------------------
  // Раньше обе телеметрии висели на `player`, а он меняется на КАЖДЫЙ тап:
  // десять тапов в секунду = двадцать лишних POST /api/track в секунду. Мобильная
  // сеть забивалась, пачки кликов и покупки вставали в очередь, а игрок видел
  // «тапнул — тормозит». Теперь вкладка шлётся только при реальной смене
  // маршрута, а час — только при смене часа (плюс один раз при входе).
  // ==========================================================================
  const playerReadyRef = useRef<boolean>(false);
  if (player && !playerReadyRef.current) playerReadyRef.current = true;
  const lastTrackedTabRef = useRef<string>('');
  const lastTrackedHourRef = useRef<number>(-1);

  // Заход на вкладку
  useEffect(() => {
    if (!playerReadyRef.current) return;
    if (lastTrackedTabRef.current === location.pathname) return;
    lastTrackedTabRef.current = location.pathname;
    trackEvent(`tab:${location.pathname}`);
  }, [location.pathname, trackEvent]);

  // Локальный час (для «Ночной Смены» и «Ранней Пташки»)
  useEffect(() => {
    if (!playerReadyRef.current) return;
    const hour = new Date().getHours();
    if (lastTrackedHourRef.current === hour) return;
    lastTrackedHourRef.current = hour;
    trackEvent('local_hour', hour);
  }, [trackEvent]);

  // Каждую минуту: сессия, «кофе-брейк» и «дзен-режим»
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      // Смена часа прямо в открытой игре — чтобы «Ночная смена» ловилась,
      // даже если игрок не перезапускал мини-апп.
      const hour = new Date(now).getHours();
      if (lastTrackedHourRef.current !== -1 && lastTrackedHourRef.current !== hour) {
        lastTrackedHourRef.current = hour;
        trackEvent('local_hour', hour);
      }
      const sessionMinutes = Math.floor((now - sessionStartRef.current) / 60_000);
      if (sessionMinutes > 0 && sessionMinutes % 5 === 0) {
        trackEvent('session', sessionMinutes);
      }
      if (!idleReportedRef.current && now - lastActivityAtRef.current >= 15 * 60_000) {
        idleReportedRef.current = true;
        trackEvent('idle_15');
      }
      if (
        !freezeReportedRef.current &&
        (player?.derived.level ?? 0) >= 10 &&
        now - lastBuyAtRef.current >= 30 * 60_000
      ) {
        freezeReportedRef.current = true;
        trackEvent('shop_freeze_30');
      }
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [player?.derived.level, trackEvent]);

  /**
   * v5.4 — гейт первого сеанса.
   *
   * Шаги выводятся из уже существующих счётчиков (totalClicks, totalCardLevels,
   * totalMissions/activeMissions), которые меняют сами действия в tapHack /
   * buyCard / startMission. Поэтому воронка в src/lib/analytics.ts остаётся
   * единственным местом, где эти шаги трекаются: двойного учёта нет.
   */
  const onboardingView = useMemo(() => onboardingViewState(player), [player]);
  const newPlayerMode = onboardingView.visible;
  const onboardingStep = onboardingView.step;
  const onboardingSeenRef = useRef(false);

  useEffect(() => {
    if (onboardingView.visible) onboardingSeenRef.current = true;
  }, [onboardingView.visible]);

  const completeOnboarding = useCallback(() => {
    if (!player || player.stats.onboardingV2Completed === true) return;
    void gameApi
      .track('onboarding_done')
      .then((res) => {
        applyServerSync(res);
        try {
          // Третий шаг закрывается именно здесь — вибро живёт рядом с записью.
          triggerHapticNotification('success');
        } catch {
          // вибро — необязательный бонус
        }
      })
      .catch(() => {
        // аналитика и онбординг не должны мешать игре
      });
  }, [applyServerSync, player]);

  useEffect(() => {
    if (!player || !onboardingSeenRef.current) return;
    if (!isOnboardingV2Enabled()) return;
    if (player.stats.onboardingV2Completed === true) return;
    if (!isStepComplete(player, ONBOARDING_STEP_COUNT)) return;
    completeOnboarding();
  }, [completeOnboarding, player]);

  // v5.7: доход в час по контрактам вместо «силы тапа» (HUD, витрина взломов).
  const gameplayV3 = isGameplayV3Enabled();
  const contractIncomePerHour = useMemo(() => {
    if (!player || !gameplayV3) return 0;
    const rewardScale = getMissionRewardScale(player.derived.level);
    const offers = player.availableMissionKeys
      .map((key) => MISSIONS_CONFIG.find((mission) => mission.key === key))
      .filter((mission): mission is (typeof MISSIONS_CONFIG)[number] => Boolean(mission))
      .map((mission) => {
        const estimatedReward = Math.round(mission.baseDataReward * rewardScale);
        return {
          tier: mission.tier ?? 1,
          durationSec: mission.durationSec,
          baseDataReward: mission.baseDataReward,
          successChance: mission.baseSuccess ?? 0.8,
          dataDeposit: getMissionEntryCost(mission, estimatedReward).data,
        };
      });
    return bestContractIncomePerHour(offers, rewardScale);
  }, [player, gameplayV3]);

  const readyContracts = useMemo(
    () => (player ? player.activeMissions.filter((mission) => isContractReady(mission.finishAt, nowMs)).length : 0),
    [player, nowMs]
  );

  const contextValue = useMemo<GameContextValue>(
    () => ({
      player,
      tgProfile,
      loading,
      initError,
      retryInit,
      busyKey,
      storageMode,
      alerts,
      offlineModalEarned,
      offlineModalTaps,
      offlineModalRetention,
      dismissOfflineModal,
      retention,
      claimOffline,
      story,
      claimStoryStep,
      setReminderOptIn,
      dismissAlert,
      pushClientAlert,
      lockdownRemainingSec,
      nowMs,
      soundMuted,
      toggleSound,
      dailyModalOpen,
      setDailyModalOpen,
      skinModalOpen,
      setSkinModalOpen,
      tutorialModalOpen,
      tutorialUnseen,
      openTutorial,
      closeTutorial,
      tapHack,
      buyCard,
      setModuleEnabled,
      startMission,
      claimMission,
      skipMission,
      refreshMissions,
      gameplayV3,
      contractIncomePerHour,
      readyContracts,
      hireNpc,
      unlockTier,
      buyBaseUpgrade,
      petAction,
      trackEvent,
      claimDailyBonus,
      resolveDailyIncident,
      claimDailyTask,
      claimDailyGoal,
      claimWeeklyGoal,
      claimContract,
      activateLollipop,
      startHack,
      finishHack,
      pendingClaims,
      claimSeasonEvent,
      buyOrEquipSkin,
      buyOrEquipProfileFrame,
      setInventoryVisibility,
      syncFromServer: applyServerSync,
      baseTheme,
      setBaseTheme,
      deskBackdrop,
      setDeskBackdrop,
      worldEnabled,
      activeLocation,
      setLocation,
      clearHeatLockdown,
      triggerPrestige,
      leaderboard,
      leaderboardSort,
      leaderboardSelf,
      setLeaderboardSort,
      refreshLeaderboard,
      updateDemoName,
      missionHistory,
      newPlayerMode,
      onboardingStep,
      completeOnboarding,
    }),
    [
      player,
      tgProfile,
      loading,
      initError,
      retryInit,
      busyKey,
      storageMode,
      alerts,
      offlineModalEarned,
      offlineModalTaps,
      offlineModalRetention,
      dismissOfflineModal,
      retention,
      claimOffline,
      story,
      claimStoryStep,
      setReminderOptIn,
      dismissAlert,
      pushClientAlert,
      lockdownRemainingSec,
      nowMs,
      soundMuted,
      toggleSound,
      dailyModalOpen,
      skinModalOpen,
      tutorialModalOpen,
      tutorialUnseen,
      openTutorial,
      closeTutorial,
      tapHack,
      buyCard,
      setModuleEnabled,
      startMission,
      claimMission,
      skipMission,
      refreshMissions,
      gameplayV3,
      contractIncomePerHour,
      readyContracts,
      hireNpc,
      unlockTier,
      buyBaseUpgrade,
      petAction,
      trackEvent,
      claimDailyBonus,
      resolveDailyIncident,
      claimDailyTask,
      claimDailyGoal,
      claimContract,
      activateLollipop,
      startHack,
      finishHack,
      pendingClaims,
      claimSeasonEvent,
      buyOrEquipSkin,
      buyOrEquipProfileFrame,
      setInventoryVisibility,
      applyServerSync,
      baseTheme,
      setBaseTheme,
      deskBackdrop,
      setDeskBackdrop,
      worldEnabled,
      activeLocation,
      setLocation,
      clearHeatLockdown,
      triggerPrestige,
      leaderboard,
      leaderboardSort,
      leaderboardSelf,
      setLeaderboardSort,
      refreshLeaderboard,
      updateDemoName,
      missionHistory,
      newPlayerMode,
      onboardingStep,
      completeOnboarding,
    ]
  );

  return (
    <GameContext.Provider value={contextValue}>
      {children}
    </GameContext.Provider>
  );
};

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used inside GameProvider');
  return ctx;
}
