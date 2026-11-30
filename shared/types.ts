export type CardCategory = 'hardware' | 'software' | 'comfort' | 'darknet';

export interface CardConfig {
  key: string;
  name: string;
  description: string;
  category: CardCategory;
  basePrice: number;
  dataPerHourPerLevel: number;
  clickBonusPerLevel?: number; // Дополнительный вклад в множитель клика
  energyMaxPerLevel?: number; // Для категории Comfort (рост Energy max от 1500 до 5000)
  heatOnBuy?: number; // Для категории Darknet (+Heat при покупке)
  minLevel?: number; // Опциональное требование к уровню игрока
  iconGlyph: string;
}

// Глобальные тиры прокачки карточек: тир открывается за Чипы + Data и поднимает потолок уровня ВСЕХ карточек.
// Так игрок не может «раскачать» одну дешёвую карточку до максимума — сначала нужно заслужить сам тир.
export interface CardTierConfig {
  tier: number; // 1..4
  title: string;
  maxLevel: number; // 10 / 15 / 20 / 25
  requiredPlayerLevel: number;
  chipCost: number;
  dataCost: number;
  description: string;
}

export type MissionTargetType = 'bad' | 'good' | 'neutral' | 'grey';

export interface MissionConfig {
  key: string;
  targetName: string;
  targetType: MissionTargetType;
  description: string;
  /** Тир сложности 1..6: чем выше, тем дольше взлом и тем больше добыча. */
  tier: number;
  /** Реальная длительность взлома в секундах: от 40 до 900 (ТЗ v3: не мгновенный клик). */
  durationSec: number;
  baseDataReward: number;
  repDelta: number;
  heatDelta: number;
  /** Опыт за успешный взлом (до множителей уровня и исхода). */
  xpReward: number;
  /** Требуемая «сила железа» (hackPower) для комфортного взлома. */
  requiredPower: number;
  /** Базовый шанс успеха у подготовленного игрока (0..1). */
  baseSuccess: number;
  minLevel?: number; // Минимальный уровень игрока, чтобы контракт появился в витрине
  cryptoDropChance?: number; // DEFAULT: шанс редкого дропа 1 Crypto на серых миссиях
  /**
   * v5.5: локация мира, из которой приходит контракт (shared/world.config.ts).
   * Поле необязательное: у сохранённых витрин старого образца его нет, и такие
   * контракты считаются уличными — см. missionLocationId().
   */
  locationId?: string;
}

export interface TeamNpcConfig {
  key: string;
  callsign: string;
  roleTitle: string;
  quote: string;
  /**
   * v6.8: одна строка биографии — лор без полотна текста. Показывается в
   * коллекции под ролью; реплика (quote) — по тапу на карточку.
   */
  bio: string;
  effectLabel: string;
  avatarUrl: string;
  costCurrency: 'data' | 'rep';
  costAmount: number;
  /** Минимальный уровень игрока: специалисты не нанимаются на старте (ТЗ v3). */
  requiredLevel: number;
  /** Сколько контрактов нужно закрыть, прежде чем синдикат вообще станет доступен. */
  requiredMissions: number;
  /** Вклад в «силу железа» (hackPower) — влияет на шанс успеха взлома. */
  hackPower: number;
  passiveBonusPct: number; // % к Data/hour (например 0.05 = +5%)
  clickBonusPct: number; // % к Data за клик (например 0.10 = +10%)
  autoClickPerSec: number; // Botmaster = 1 клик/сек
  heatReductionPct: number; // Fence = 0.20 (-20% к приросту Heat)
  unlocksGreyMissions: boolean; // Analyst = true
}

// ===================== ПИТОМЦЫ (компаньоны) =====================
export type PetBuffType = 'passive' | 'click' | 'heat' | 'mission';

export interface PetConfig {
  key: string;
  name: string;
  species: string;
  emoji: string;
  description: string;
  quote: string;
  costCurrency: 'data' | 'crypto' | 'rep';
  costAmount: number;
  requiredLevel: number; // Питомцы тоже не для первого дня (ТЗ v3)
  buffType: PetBuffType;
  buffPct: number; // Базовый баф при полной сытости (0.03 = +3%)
  buffLabel: string;
  missionBonusPct?: number; // Дополнительный бонус к награде за контракты (для морской свинки)
  hungerDecayPerHour: number; // Сколько сытости теряется за час (100 -> 0 за ~48 ч)
  feedHunger: number; // Сколько сытости восстанавливает одно кормление
  feedCooldownHours: number;
  feedBaseCost: number; // Минимальная цена корма в Data
}

export interface PetState {
  key: string;
  hunger: number; // Сытость на момент lastFedAt (0..100) — дальше убывает линейно во времени
  lastFedAt: string;
  feedCount: number;
  affection: number; // 1..10 — «привязанность», растёт от количества кормлений
  effectiveHunger: number; // Сытость прямо сейчас (рассчитана сервером)
  isHungry: boolean; // effectiveHunger < 30 -> баф отключён
  buffMultiplier: number; // Итоговый множитель бафа (0..~1.27)
  canFeedAt: string; // Время, когда снова можно покормить
}

// ===================== БАЗА: ПАССИВНЫЕ ПОКУПКИ =====================
export interface BaseUpgradeConfig {
  key: string;
  requiredLevel?: number; // Минимальный уровень игрока для покупки
  name: string;
  description: string;
  effectLabel: string; // Описание эффекта на 1 уровне
  icon: string;
  maxLevel: number;
  basePrice: number; // Data за 1-й уровень
  priceGrowth: number; // Множитель цены за уровень
  baseChipCost: number; // Чипы за 1-й уровень
  effectPerLevel: number; // Числовой эффект на уровень (трактовка зависит от key)
}

export type AchievementRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'secret';

export interface AchievementConfig {
  key: string;
  title: string;
  description: string;
  cryptoReward: number;
  icon: string;
  rarity: AchievementRarity;
  // Секретные ачивки полностью скрыты (нет ни названия, ни описания, ни картинки) до открытия
  secret?: boolean;
  // Необязательная награда Чипами/Data за особенно «душные» достижения
  chipReward?: number;
  dataReward?: number;
}

export type SkinCategory = 'desk' | 'ui' | 'avatar';

export interface SkinConfig {
  key: string;
  name: string;
  description: string;
  category: SkinCategory; // рабочий стол / элементы интерфейса / аватар
  cryptoCost: number;
  requiredLevel?: number;
  prestigeRequired?: boolean;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  cssFilter: string;
  clickBonusPct: number; // DEFAULT: небольшой косметический бонус к стилю/клику
  /** Эмодзи-аватар для категории 'avatar' (0 = не аватар). */
  avatarGlyph?: string;
  /**
   * v3.6.5: цвета интерфейса для категории 'ui'.
   * До этого UI-скин не перекрашивал ничего — палитра бралась из базовой темы.
   * Здесь задаётся только хром (панели, рамки, акценты), арт сцены не трогается.
   */
  uiTokens?: {
    /** Основной акцент интерфейса: подписи, активные вкладки, рамки. */
    accent: string;
    /** Второй акцент: градиенты кнопок, бейджи. */
    accent2: string;
    /** Подложка панелей и шапки. */
    panel: string;
    /** Текст на подложке панели. */
    text: string;
  };
}

export type AlignmentBranch = 'neutral' | 'white_hat' | 'black_hat';

/** Предметы постоянного профиля: всё, что игрок получил и может показать. */
export type InventoryItemKind = 'reward' | 'frame' | 'skin' | 'achievement' | 'companion' | 'consumable';
export type InventoryEquipAction = 'profile_frame' | 'skin' | null;

export interface InventoryItemDefinition {
  key: string;
  kind: InventoryItemKind;
  name: string;
  description: string;
  icon: string;
  source: string;
  accent: string;
  /** Можно ли применить предмет к профилю/аватару. Памятные призы — false. */
  usable: boolean;
  equipAction: InventoryEquipAction;
  equipKey?: string;
  imageUrl?: string;
}

/** Редкость расходника: чем выше, тем реже выпадает и тем сильнее эффект. */
export type ItemRarity = 'common' | 'rare' | 'epic';

/**
 * Эффект расходника. Описание — данные, а не поведение: сам эффект считает
 * только сервер (см. `applyInventoryAction` в api/_lib/gameEngine.ts).
 */
export type ConsumableEffect =
  | { kind: 'energy'; amount: number }
  | { kind: 'heat'; amount: number }
  | { kind: 'exploit'; successBonus: number }
  | { kind: 'channel'; multiplier: number; durationSec: number }
  | { kind: 'phoenix'; refundPct: number }
  /**
   * v1.8 «Предметы и эффекты»: процент к СКОРОСТИ регена CPU, не к запасу.
   * Абсолютное «+N CPU» — роль кофе-рафа (энергия #75), поэтому здесь только
   * множитель скорости и время. Складывается с апгрейдами Базы аддитивно и
   * упирается в общий потолок MAX_TOTAL_ENERGY_REGEN_BONUS.
   */
  | { kind: 'regen'; pctBoost: number; durationSec: number }
  /**
   * v1.8: пассивный эффект. Работает, пока предмет лежит в инвентаре; применить
   * вручную нельзя, второй экземпляр ничего не добавляет (один эффект на игрока).
   */
  | { kind: 'passive_drop_reroll'; chance: number };

/**
 * v1.9 «Три бустера дня» (пакет D): эффект покупного бустера.
 *
 * Все три — временные и не-доходные. Ни Data, ни тапы, ни шанс контракта здесь
 * не множатся: это прямое ограничение владельца, действующее с пакета C.
 */
export type BoosterEffect =
  | { kind: 'regen'; pctBoost: number; durationSec: number }
  | { kind: 'heat'; relief: number; shieldSec: number }
  | { kind: 'second_roll'; rolls: number };

/** Бустер дня, который продаётся за чипы на экране «Задания». */
export interface BoosterDefinition {
  key: string;
  name: string;
  description: string;
  icon: string;
  /** Токен цвета темы (var(--ui-…)), не hex. */
  accent: string;
  durationLabel: string;
  effect: BoosterEffect;
}

/**
 * v1.9: покупки бустеров за игровые сутки.
 *
 * `purchases` задаёт и цену следующей покупки (10 → 15 → 20), и лимит (3).
 * `byKey` хранит время покупки каждого типа: повторный того же типа в те же
 * сутки запрещён, а после смены дня счётчик обнуляется целиком.
 */
export interface BoosterDayState {
  dayKey: string;
  purchases: number;
  byKey: Record<string, string>;
}

/** Предмет, который выпадает из игры и тратится по кнопке «Использовать». */
export interface ConsumableItemDefinition extends InventoryItemDefinition {
  kind: 'consumable';
  rarity: ItemRarity;
  effect: ConsumableEffect;
  /** Сколько секунд длится эффект (для карточки и таймера в UI). */
  durationLabel?: string;
  /**
   * v1.8: сколько раз в игровые сутки предмет можно применить. Не задан —
   * лимита нет (так живут все пять предметов #75, их правила не меняются).
   */
  dailyLimit?: number;
  /**
   * v1.8: пассивный предмет. Такой не ролится обычным дропом и не применяется
   * по кнопке — он либо лежит в инвентаре и работает, либо его нет.
   */
  passive?: boolean;
}

/** Стопка предметов в инвентаре игрока (player_items). */
export interface PlayerItemStack {
  key: string;
  qty: number;
  firstAcquiredAt: string;
  updatedAt: string;
}

export interface PlayerInventoryState {
  /** Полный набор известных полученных предметов, включая будущие награды. */
  ownedKeys: string[];
  /** Только предметы, которые игрок сознательно открыл для других. */
  showcaseKeys: string[];
}

export interface PublicProfileItem extends InventoryItemDefinition {
  equipped?: boolean;
}

export interface PublicProfile {
  profileId: string;
  username: string;
  level: number;
  rankTitle: string;
  prestigeCount: number;
  avatarKey?: string;
  profileFrameKey?: string;
  items: PublicProfileItem[];
  viewerIsOwner: boolean;
}

export interface PublicProfileResponse {
  ok: true;
  profile: PublicProfile;
}

export interface InventoryActionResponse {
  ok: true;
  player: PlayerState;
  storageMode: 'supabase' | 'memory-fallback';
}


export interface ActiveMissionInstance {
  id: string;
  missionKey: string;
  targetName: string;
  targetType: MissionTargetType;
  startedAt: string;
  finishAt: string;
  reward: number;
  repDelta: number;
  heatDelta: number;
  cryptoReward: number;
  xpReward: number;
  /** Взнос, списанный при запуске: сохраняется для истории и активной карточки. */
  entryEnergyCost?: number;
  entryDataCost?: number;
  /** Зафиксированный на старте шанс успеха (0..1) — игрок видит, на что шёл. */
  successChance: number;
  /** Исход фиксируется сервером в момент забора: success / partial / fail. */
  outcome?: 'success' | 'partial' | 'fail' | null;
}

// Счётчики для «неочевидных» достижений. Живут в players.stats (jsonb), считает сервер.
export type DailyTaskKind = 'tap' | 'mission_start' | 'mission_complete';

export interface ProfileFrameConfig {
  key: string;
  name: string;
  description: string;
  accent: string;
  background: string;
  glow: string;
  source: string;
  /** Необязательный арт поверх аватара для особых временных рамок. */
  iconUrl?: string;
  /** Полный временный аватар, который заменяет Telegram-фото в профиле и рейтинге. */
  avatarUrl?: string;
  /** Встроенный анимированный аватар без внешнего файла. */
  avatarMode?: 'matrix_rain';
  /** Текст, который должен быть читаемым внутри анимированного аватара. */
  avatarLabel?: string;
  /** CSS-градиент рамки для специальных косметических подарков. */
  borderImage?: string;
  /** Такая рамка не покупается и автоматически снимается по expiry в stats. */
  temporary?: boolean;
  /** Персональный подарок администратора: нельзя купить или разблокировать через API. */
  giftOnly?: boolean;
  eventKey?: string;
  /** Цена Crypto для постоянной покупки в магазине; у event-наград её нет. */
  cryptoCost?: number;
  /** Рамки магазина открываются только с этого уровня. */
  requiredLevel?: number;
}

export interface SeasonEventTaskDefinition {
  key: string;
  kind: DailyTaskKind;
  target: number;
  title: string;
  description: string;
  icon: string;
}

export interface SeasonEventDayState {
  day: number;
  dayKey: string;
  /** Уровень, зафиксированный сервером при создании набора задач. */
  levelAtGeneration: number;
  tasks: SeasonEventTaskDefinition[];
  progress: Record<string, number>;
  completed: boolean;
  completedAt?: string | null;
}

export interface SeasonEventScenario {
  day: number;
  title: string;
  description: string;
  system: string;
}

export interface SeasonEventState {
  /** Версия формата нужна, чтобы старые глобальные goals не мигрировали в новый ивент. */
  version: 2;
  eventKey: string;
  weekKey: string;
  currentDay: number;
  /** Ключи 1…7 появляются только при наступлении соответствующего календарного дня. */
  days: Record<string, SeasonEventDayState>;
  completedDays: number[];
  /** Эти флаги означают уже выданные навсегда косметические награды. */
  participationClaimed: boolean;
  masteryClaimed: boolean;
}

export interface DailyTaskDefinition {
  key: string;
  kind: DailyTaskKind;
  target: number;
  rewardXp: number;
  icon: string;
  title: string;
  description: string;
}

/**
 * Сезонный буст «Леденец» (v6.3): окно ×2 Data и день последней активации.
 * Ничего не копится — только временная метка.
 */
export interface LollipopState {
  activeUntil: string | null;
  lastActivatedDayKey: string | null;
}

/**
 * Взлом (v6.2): одна активная сессия на 30 секунд.
 * Хранится в stats jsonb; seed детерминирует раскладку узлов, поэтому сервер
 * может проверить итог, не храня сетку.
 */
export interface HackSessionState {
  id: string;
  difficulty: 'easy' | 'medium' | 'hard';
  seed: number;
  startedAt: string;
  endsAt: string;
  /** Сколько CPU Charge списано на вход (для честного итога в интерфейсе). */
  cost: number;
  finished: boolean;
  /** Подтверждённый итог — нужен для экрана результата после перезагрузки. */
  safeHits?: number;
  trapHits?: number;
  dataGained?: number;
  heatGained?: number;
}

/**
 * Контракты (v6.1): три пассивные цели на игровые сутки.
 * Хранятся в том же stats jsonb, без новых таблиц и полей верхнего уровня.
 */
export interface ContractState {
  dayKey: string;
  /** Ключи из shared/contracts.config.ts, не больше MAX_ACTIVE_CONTRACTS. */
  ids: string[];
  progress: Record<string, number>;
  claimed: string[];
}

/** Постоянная часть ежедневных поручений хранится внутри уже существующего stats jsonb. */
export interface DailyTaskState {
  dayKey: string;
  taskKeys: string[];
  progress: Record<string, number>;
  claimed: string[];
}

/**
 * «Цели дня» (v1.6): три серверные цели на UTC-сутки с ручным сбором.
 * Отдельная система — контракты дня, ежедневные поручения и дневной бонус
 * Crypto работают как раньше и с целями не связаны.
 */
export type DailyGoalKind = 'taps' | 'hacks' | 'contracts' | 'cpu' | 'data' | 'item_use';

export interface DailyGoalDefinition {
  key: DailyGoalKind;
  title: string;
  /** Шаблон с `{target}` — таргет подставляет конфиг, UI ничего не считает. */
  description: string;
  /** Короткая подпись для чипа/точки на входе. */
  shortTitle: string;
}

export interface DailyGoalState {
  key: DailyGoalKind;
  /** Таргет фиксируется на момент создания доски: уровень не «пересчитывает» день. */
  target: number;
  progress: number;
  claimed: boolean;
}

export interface DailyGoalsState {
  version: 1;
  /** UTC-дата вида YYYY-MM-DD — смена значения означает новую доску. */
  date: string;
  goals: DailyGoalState[];
}

/** v2.0 (пакет E): ключ недельной цели. Доска фиксированная, рандома нет. */
export type WeeklyGoalKey = 'hacks' | 'contracts' | 'active_days';

export interface WeeklyGoalReward {
  chips: number;
  crypto: number;
}

export interface WeeklyGoalDefinition {
  key: WeeklyGoalKey;
  title: string;
  /** Шаблон с `{target}` — таргет подставляет конфиг, UI ничего не считает. */
  description: string;
  /** Короткая подсказка «сколько это в днях». */
  hint: string;
}

export interface WeeklyGoalState {
  key: WeeklyGoalKey;
  /** Таргет фиксируется на момент создания доски недели. */
  target: number;
  progress: number;
  claimed: boolean;
  /** Только для «серии»: игровые дни (UTC+3), в которые была активность. */
  days?: string[];
}

/**
 * v3.0 (пакет F): журнал flat-бонусов за тиры и уровневые рубежи.
 *
 * Хранится в `stats.flatBonuses` и означает буквально «что уже начислено», а не
 * «что положено»: выдача идемпотентна и не откатывается. Сумма журнала уходит в
 * computeDerivedStats как АБСОЛЮТНЫЕ прибавки (Data/час, запас CPU, сила тапа),
 * поэтому повторный синк не может ничего удвоить.
 */
export interface FlatBonusesState {
  version: number;
  /** Открытые тиры, бонус по которым уже выдан (2, 3, 4). */
  tiers: number[];
  /** Уровневые рубежи, бонус по которым уже выдан (5, 10, …, 60). */
  levels: number[];
}

/** Сумма журнала: ровно то, что прибавляется к derived (без множителей). */
export interface FlatBonusTotals {
  dataPerHour: number;
  maxEnergy: number;
  clickPower: number;
}

export interface WeeklyGoalsState {
  version: 1;
  /** Ключ игровой недели вида YYYY-W48 (UTC+3, сброс в понедельник). */
  weekKey: string;
  goals: WeeklyGoalState[];
}

/** Один серверный выбор в ежедневном киберинциденте. */
export interface DailyIncidentChoiceDefinition {
  key: string;
  title: string;
  description: string;
  icon: string;
}

export interface DailyIncidentDefinition {
  key: string;
  title: string;
  brief: string;
  system: string;
  choices: readonly DailyIncidentChoiceDefinition[];
}

export interface DailyIncidentOutcomeState {
  data: number;
  crypto: number;
  rep: number;
  heat: number;
  summary: string;
}

/** Состояние одного неизменяемого инцидента за московские сутки. */
export interface DailyIncidentState {
  version: 1;
  dayKey: string;
  incidentKey: string;
  choiceKey?: string | null;
  resolvedAt?: string | null;
  outcome?: DailyIncidentOutcomeState | null;
}

import type { StorySnapshot } from './story.config';

/**
 * v1.8: сколько раз за игровые сутки применён каждый расходник.
 * Живёт в stats jsonb — миграция не нужна, а смена дня просто обнуляет счётчик.
 */
export interface ConsumableUsageState {
  dayKey: string;
  byKey: Record<string, number>;
}

export interface PlayerProgressStats {
  tutorialTabs: string[]; // Просмотренные главы Академии
  tutorialOpens: number;
  tabsVisited: string[]; // Посещённые вкладки приложения
  petFeedings: number;
  petHungrySeen: number;
  missionFails: number;
  missionTypes: string[]; // Типы завершённых контрактов (bad/good/neutral/grey)
  greyMissions: number; // Сколько выполнено серых контрактов
  nightSessions: number; // Заходы ночью (03:00–04:59)
  earlySessions: number; // Заходы до 07:00
  idleSessions: number; // «Кофе-брейки» без кликов
  maxSessionMinutes: number;
  bestHeatEscape: number; // Максимальный Heat, с которого не словил штраф
  heatPenalties: number; // Сколько раз срабатывал киберпатруль
  shopFreezeMinutes: number; // Минуты без покупок после 10 уровня
  petFeedingStreakDays: number;
  lastPetFeedDay: string | null;
  trackEventsToday: number;
  trackEventsDay: string | null;
  /**
   * v5.4: гейт первого сеанса пройден. Хранится в существующем stats jsonb —
   * новой таблицы и миграции не требуется, старые сейвы читаются как false.
   */
  onboardingV2Completed?: boolean;
  /**
   * v5.5: где игрок сейчас (ключ из shared/world.config.ts). Живёт в существующем
   * stats jsonb — новой таблицы и миграции не требуется. Нет поля = Комната.
   */
  locationId?: string;
  /** Опыт по классам целей: сколько успехов и провалов было для каждого типа. */
  hackSuccessByType: Record<string, number>;
  hackFailByType: Record<string, number>;
  /**
   * v6.11: успешные взломы по тирам (ключ — тир 1..6). Инкрементируется только
   * на исходе success; провал и частичный результат счётчик не двигают.
   * Живёт в существующем players.stats jsonb — миграции не требуется.
   */
  hacksByTier: Record<string, number>;
  /**
   * v2.2 (флаг CPU_UPKEEP_V1): ключи модулей, которые игрок выключил вручную.
   * Живёт в существующем players.stats jsonb — миграции не требуется.
   * Нет поля = все купленные модули включены (прежнее поведение).
   */
  cpuOff?: string[];
  /**
   * v1: id объявления о перезапуске, которое игрок уже видел
   * (shared/launch.config.ts). undefined = ещё не видел → покажем на init.
   * Живёт в существующем players.stats jsonb — миграции не требуется.
   */
  launchAnnouncement?: string;
  /**
   * ECONOMY_V2: одноразовый сброс аккаунта в стартовое экономическое состояние
   * уже выполнен. Уровень игрока и ачивки сохраняются — обнуляются только Data,
   * Crypto, уровни карточек и незавершённые контракты. Маркер обязателен: без
   * него сброс повторялся бы на каждом init.
   */
  economyV2Reset?: boolean;
  /** Когда выполнен сброс (ISO) — для отчёта и поддержки. */
  economyV2ResetAt?: string | null;
  /** Всего XP добыто (дублирует players.xp для статистики профиля). */
  totalXpEarned: number;
  /** Когда последний раз начислялась «фоновая копилка тапов» (ISO). */
  lastTapClaimAt?: string | null;
  /** v3.2: игровой день (YYYY-MM-DD по Москве), за который считаем активность. */
  activeDayKey?: string | null;
  /** v3.8: три персональных ежедневных поручения и их серверный прогресс. */
  dailyTasks?: DailyTaskState;
  /** v1.6: три серверные цели дня с ручным сбором награды (UTC-сутки). */
  dailyGoals?: DailyGoalsState;
  /** v2.0 (пакет E): недельная доска — три цели на игровую неделю. */
  weeklyGoals?: WeeklyGoalsState;
  /**
   * Накопительный счётчик собранных недельных заданий (трофей за 10). Не
   * сбрасывается со сменой недели — иначе трофей был бы недостижим.
   */
  weeklyGoalsDone?: number;
  /**
   * v3.0 (пакет F): выданные flat-бонусы тиров и уровневых рубежей. Старый сейв
   * без поля получает журнал на первом же синке по уже достигнутому прогрессу.
   */
  flatBonuses?: FlatBonusesState;
  /** v6.1: контракты дня — пассивные цели на тапы, CPU Charge и Heat. */
  contracts?: ContractState;
  /** v6.2: текущая/последняя сессия взлома. */
  hackSession?: HackSessionState;
  /** v6.3: сезонный леденец (×2 Data на час, раз в сутки). */
  lollipop?: LollipopState;
  /**
   * v6.8: сюжет. Оба списка живут в существующем stats jsonb, поэтому старые
   * сейвы читаются как «ничего не забрано» и получают прогресс из фактов.
   */
  storyClaimed?: string[];
  /** Главы, чья награда за всю главу уже выдана (ключи arc id). */
  storyChaptersPaid?: string[];
  /** Анонсы ивентов: ключ `${event}:${startIso}` → когда показали. */
  eventAnnouncements?: Record<string, string>;
  /**
   * v6.4: запас тап-цикла (bucket 6 тап/с + пачка 20). Живёт в stats jsonb —
   * новой таблицы и миграции не требуется, старые сейвы стартуют с полным запасом.
   */
  tapBudget?: { tokens: number; at: number };
  /** v3.13: один серверный киберинцидент с выбором в каждые московские сутки. */
  dailyIncident?: DailyIncidentState;
  /** v3.9: прогресс текущей 7-дневной сезонной операции. */
  seasonEvent?: SeasonEventState;
  /** v3.9: профильные рамки, открытые за косметические события. */
  unlockedProfileFrames?: string[];
  /** v3.9: выбранная рамка, видимая в турнирной таблице. */
  equippedProfileFrame?: string;
  /** v3.2: сколько секунд активной игры набрано в текущем игровом дне. */
  activeSecondsToday?: number;
  /** v3.5: игровой день, за который считаем суточный лимит Чипов. */
  chipsDayKey?: string | null;
  /** v3.5: сколько Чипов уже выбито за этот день (для лимита и для UI). */
  chipsToday?: number;
  /** v3.5: день, за который уже показали предупреждение о лимите (без спама). */
  chipsCapNotifiedDay?: string | null;
  /** v3.7: версия ручного скана целей — хранится в stats, чтобы Vercel-инстансы видели один оффер. */
  missionRefreshSalt?: number;
  /** v3.7: серверное время последнего ручного скана; auto-refresh не продлевает cooldown. */
  lastMissionRefreshAt?: string | null;
  /** v3.12: временная рамка-подарок автоматически исчезает после этого ISO-времени. */
  equippedProfileFrameExpiresAt?: string | null;
  /** v3.6.1: выбранная базовая тема оформления (classic | femme). */
  baseTheme?: string;
  /**
   * v1.7: активная тема оформления (см. shared/theme.config.ts). Пока в игре
   * одна тема — `miami_desk`; поле нужно, чтобы будущие темы включались цельно
   * и без миграций (лежит в jsonb stats).
   */
  themeId?: string;
  /** v4.1: выбранный «вид из окна» (см. shared/backdrops.config.ts). */
  deskBackdrop?: string;
  /**
   * v3.6.5: отдельные слоты косметики.
   * Раньше все три категории писались в players.equipped_skin, поэтому
   * надевание интерфейса сбрасывало стол и аватар. Теперь стол остаётся
   * в players.equipped_skin, а эти два поля живут в stats (jsonb) — миграция не нужна.
   */
  equippedUi?: string;
  equippedAvatar?: string;
  /**
   * v1 «Инвентарь оживает»: есть непросмотренный дроп — точка на кнопке
   * инвентаря. Живёт в существующем stats jsonb, сбрасывается при открытии.
   */
  hasNewItems?: boolean;
  /**
   * v1: «Эксплойт-инъекция» применена и ждёт следующего контракта.
   * Тратится при старте контракта, не при применении.
   */
  exploitInjectionReady?: boolean;
  /** v1: до какого момента (ISO) действует «Модификатор канала» ×1.25 Data. */
  channelBoostUntil?: string | null;
  /**
   * v1.8: до какого момента (ISO) действует «Энерго-напиток» — процент к
   * скорости регена CPU. Процент берётся из каталога предметов, поэтому в сейве
   * хранится только время: перебалансировка не потребует правок у игроков.
   */
  regenBoostUntil?: string | null;
  /** v1.8: счётчик применений расходников за игровые сутки (дневные лимиты). */
  consumableUsage?: ConsumableUsageState | null;
  /** v1.9: покупки бустеров дня — лимит 3 и запрет повтора типа. */
  boostersToday?: BoosterDayState | null;
  /** v1.9: «Турбо-ядро» — до какого момента (ISO) реген ускорен на +40%. */
  turboRegenUntil?: string | null;
  /** v1.9: «Крио-прогон» — до какого момента (ISO) Heat-штраф поглощается. */
  heatShieldUntil?: string | null;
  /** v1.9: «Второй ролл» — куплен и ждёт следующего успешного взлома. */
  secondRollReady?: boolean;
  /** v1: уровни 5/10/15/20, за которые гарантированный предмет уже выдан. */
  itemMilestones?: string[];
  /** v4.0: постоянные предметы профиля, вручную выданные награды и витрина. */
  inventoryOwned?: string[];
  inventoryShowcase?: string[];
  /** v3.2: последний день, в котором набрано 8+ минут активности (даёт право на оффлайн). */
  lastQualifiedDayKey?: string | null;
  /** v3.2: время последнего запроса к серверу — «пульс» активной сессии. */
  lastActiveAt?: string | null;
  /** v3.2: одноразовая поблажка для сейвов, созданных до появления счётчиков. */
  offlineGraceUsed?: boolean;
  /**
   * v5.6: время последнего захода (ISO). Пишется в init, читается на следующем
   * init — из него считается оффлайн «пока тебя не было». Новой колонки в
   * players не нужно: поле живёт в существующем stats jsonb.
   */
  lastSeenAt?: string | null;
  /**
   * v5.6: начисленный, но ещё не забранный оффлайн. Модал welcome-back
   * показывает эту сумму, а реальную выплату делает только сервер по
   * действию claim_offline (идемпотентно — повторный клайм вернёт 0).
   */
  pendingOffline?: PendingOfflineEarnings | null;
  /** v5.6: когда последний раз забирали оффлайн (ISO) — «раз за сессию». */
  lastOfflineClaimAt?: string | null;
  /** v5.6: UTC-дата последнего дневного клайма ('YYYY-MM-DD'), только сервер пишет. */
  lastDailyClaim?: string | null;
  /** v5.6: длина стрика 1..7 (зеркало players.daily_streak для UI без нового запроса). */
  dailyStreak?: number;
  /** v5.6: какая клетка streak bar — сегодняшняя цель (1..7). */
  dailyStreakDay?: number;
  /** v5.6: бонус за сегодняшний UTC-день уже забран. */
  dailyClaimedToday?: boolean;
  /** v5.6: игрок сам включил напоминания в Telegram (default OFF). */
  reminderOptIn?: boolean;
  /** v5.6: последнее отправленное напоминание (ISO) — серверный rate limit 24 ч. */
  lastReminderSentAt?: string | null;
  /** v5.6: журнал реферальных привязок текущего игрока (см. shared/referral.config.ts). */
  referrals?: ReferralLedgerEntry[];
  /** v5.6: кто пригласил этого игрока (0/undefined = пришёл сам). */
  referredByTgId?: number;
  /** v5.6: когда приглашённый сыграл первый верифицированный сеанс (ISO). */
  referralQualifiedAt?: string | null;
  /** v5.6: welcome-бонус приглашённому уже выдан (одноразово). */
  refereeWelcomeGranted?: boolean;
}

/** v5.6: запись о приглашении в stats.referrals (без новой таблицы). */
export interface ReferralLedgerEntry {
  /** Telegram ID пригласившего. */
  referrerTgId: number;
  /** Telegram ID приглашённого (в его собственной записи совпадает с owner). */
  refereeTgId: number;
  /** Когда привязка создана (ISO). */
  createdAt: string;
  /** 'attributed' — привязан, 'qualified' — сыграл первый сеанс. */
  status: 'attributed' | 'qualified';
  /** Когда приглашённый квалифицировался (ISO) — null, пока не сыграл. */
  qualifiedAt?: string | null;
}

/** v5.6: оффлайн-копилка, посчитанная на init, но ещё не выплаченная. */
export interface PendingOfflineEarnings {
  /** Сколько Data начислено за отсутствие (уже с ×0.5 и капом 8 ч). */
  data: number;
  /** Сколько секунд игрока не было. */
  awaySeconds: number;
  /** Когда посчитали (ISO) — старые pending не платим. */
  computedAt: string;
}

export interface DerivedStats {
  level: number;
  totalCardLevels: number;
  xpIntoLevel: number;
  xpToNext: number;
  totalXp: number;
  /** Сила железа: суммарная подготовка к взломам (карточки + команда + база). */
  hackPower: number;
  nextLevelProgress: number; // 0..4 из 5 (устарело, оставлено для совместимости UI)
  rankIndex: number; // 1..N
  rankTitle: string;
  alignment: AlignmentBranch;
  maxEnergy: number;
  energyRegenPerSec: number;
  clickPower: number;
  dataPerHour: number;
  autoClickPerSec: number;
  heatMultiplier: number;
  missionRewardBonusPct: number;
  offlineCapSeconds: number;
  cardPriceDiscountPct: number;
  cryptoDropBonusPct: number;
  autoFeedEnabled: boolean;
  feedDiscountPct: number;
  missionSlots: number;
  unlockedGreyMissions: boolean;
  deskStage: 1 | 5 | 10 | 15 | 20 | 25 | 30;
  prestigeMultiplier: number;
  cardTier: number;
  maxCardLevel: number;
  /** v3.0 (пакет F): сколько Data/час даёт flat-слой (тиры), без множителей. */
  flatDataPerHour: number;
  /** v3.0 (пакет F): сколько ЗАПАСА CPU даёт flat-слой. Не скорость регена. */
  flatMaxEnergy: number;
  /** v3.0 (пакет F): абсолютная прибавка к силе тапа с уровневых рубежей. */
  flatClickPower: number;
  /**
   * v2.2 (флаг CPU_UPKEEP_V1): сколько CPU держат включённые модули.
   * Поля присутствуют ТОЛЬКО когда флаг включён — клиент по их наличию и
   * понимает, что механика жива, и не тащит в бандл отдельный проброс флагов.
   */
  cpuReserved?: number;
  /** v2.2: сколько CPU осталось свободным (потолок минус резерв). */
  cpuFree?: number;
  /** v2.2: upkeep самого дешёвого ещё не купленного модуля — «до следующего». */
  cpuNextModule?: number;
  /**
   * ECONOMY_V2: включена ли новая кривая. Поле есть ВСЕГДА (в отличие от полей
   * CPU-рига) и служит единственным источником правды для клиента: сервер
   * решает, какую цену списать, клиент обязан рисовать ту же.
   */
  economyV2?: boolean;
}

export interface PlayerState {
  id: string;
  tgId: number;
  username: string;
  data: number;
  crypto: number;
  chips: number;
  xp: number;
  energy: number;
  energyUpdated: string;
  heat: number;
  rep: number;
  prestigeCount: number;
  cardTier: number;
  clickBlockedUntil: string | null;
  dailyStreak: number;
  lastDailyClaim: string | null;
  equippedSkin: string;
  unlockedSkins: string[];
  totalClicks: number;
  totalMissions: number;
  cards: Record<string, number>; // card_key -> level (1..60)
  team: string[]; // hired npc_keys
  pets: PetState[];
  baseUpgrades: Record<string, number>;
  stats: PlayerProgressStats;
  activeMissions: ActiveMissionInstance[];
  availableMissionKeys: string[];
  missionsRefreshedAt: string;
  achievements: string[];
  inventory: PlayerInventoryState;
  /** Выпавшие расходники: ключ, количество и время первого получения. */
  items: PlayerItemStack[];
  /**
   * v1.8: единственный активный пассивный эффект (или null). Считает сервер:
   * дубликаты предмета не стакаются, второй пассивный предмет не включается
   * автоматически — иначе правило «один пассив на игрока» нарушилось бы.
   */
  passiveItemKey?: string | null;
  derived: DerivedStats;
}

/** По какой метрике строится турнирная таблица. */
export type LeaderboardSort = 'data' | 'xp' | 'level';

export interface LeaderboardEntry {
  /** Непрозрачный стабильный идентификатор публичного профиля (UUID записи). */
  profileId?: string;
  username: string;
  /** Косметика профиля, видимая всем в таблице; сервер возвращает только ключи. */
  avatarKey?: string;
  profileFrameKey?: string;
  level: number;
  data: number;
  /** Суммарный накопленный опыт — не тратится, поэтому честно показывает прогресс. */
  xp: number;
  rankTitle: string;
  prestigeCount: number;
  isCurrentUser?: boolean;
}

/**
 * Своя строка в рейтинге. Нужна, чтобы игрок видел место, даже если он
 * не попал в топ-100 — иначе таблица «не про него» и играть неинтересно.
 */
export interface LeaderboardSelf {
  rank: number;
  total: number;
  level: number;
  data: number;
  xp: number;
  /** Метрика, по которой посчитано место. */
  metric: LeaderboardSort;
  /** Моё значение в этой метрике. */
  value: number;
  /** Ник игрока прямо над тобой (null — ты первый). */
  aheadUsername: string | null;
  aheadValue: number | null;
  /** Сколько не хватает до места выше (в единицах метрики). */
  gap: number;
}

export interface LeaderboardResponse {
  ok: true;
  sort: LeaderboardSort;
  entries: LeaderboardEntry[];
  me: LeaderboardSelf | null;
}

export interface GameAlert {
  id: string;
  type: 'info' | 'success' | 'warning' | 'penalty' | 'achievement';
  title: string;
  message: string;
}

export interface ApiSyncResponse {
  ok: true;
  player: PlayerState;
  offlineEarned?: number;
  /** Сколько «фоновых тапов» накопилось за отсутствие (для окна «пока вас не было»). */
  offlineTaps?: number;
  /** v3.3: сколько кликов из присланного «хвоста» сервер реально зачёл (остаток клиент досылает). */
  appliedClicks?: number;
  alerts?: GameAlert[];
  storageMode: 'supabase' | 'memory-fallback';
  /**
   * v5.6: снимок retention-петли в том же init/sync-ответе — нового эндпоинта
   * для «пока тебя не было» и streak bar не нужно.
   */
  retention?: RetentionSnapshotPayload;
  /** v5.6: реферальная ссылка по tgId и журнал приглашений. */
  referral?: ReferralPayload;
  /**
   * v6.8: сюжетный снимок — какая глава активна, строка «состояние мира» и
   * сколько шагов можно забрать. Тексты глав остаются в shared/story.config.ts
   * (ленивый чанк), поэтому в главный бандл попадает только эта сводка.
   */
  story?: StorySnapshot;
}

/** v5.6: то, что сервер говорит клиенту про оффлайн/стрик/напоминания. */
export interface RetentionSnapshotPayload {
  enabled: boolean;
  lastSeenAt: string | null;
  pendingOffline: PendingOfflineEarnings | null;
  offlineCapHours: number;
  lastDailyClaim: string | null;
  dailyStreak: number;
  dailyStreakDay: number;
  dailyClaimedToday: boolean;
  reminderOptIn: boolean;
  /** Есть ли TELEGRAM_BOT_TOKEN: без него UI показывает заглушку. */
  reminderAvailable: boolean;
}

/** v5.6: реферальный блок профиля. */
export interface ReferralPayload {
  enabled: boolean;
  /** https://t.me/<bot>?start=ref_<tgId> */
  tgLink: string | null;
  /** Кодовая ссылка v3.5 (?startapp=ref_<code>) — оставлена для совместимости. */
  codeLink?: string | null;
  referrerTgId: number | null;
  referralQualifiedAt: string | null;
  ledger: ReferralLedgerEntry[];
  /** Недельный кап K и сколько уже приглашено за 7 суток. */
  weeklyCap: number;
  rules: string;
}
