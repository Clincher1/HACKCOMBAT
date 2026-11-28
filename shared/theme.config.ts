// ============================================================================
// ТЕМА (v1.7) — единая сущность оформления
// ----------------------------------------------------------------------------
// Зачем: до v1.7 стиль собирался из четырёх независимых слоёв — базовая тема,
// скин стола, скин интерфейса, скин аватара и фон окна. Игрок мог получить
// «микс» из разных наборов, и целостный вид ломался. Отсюда правило:
//
//   ТЕМА — это ОДНА цельная единица: палитра + фон + звук тапа + условие
//   открытия. Всё, что относится к оформлению, живёт в ней и меняется разом.
//
// Сейчас тема одна — `miami_desk`. Она полностью повторяет текущий дефолтный
// вид (тёплый «Сан-Мираж»), поэтому визуально ничего не меняется: игроки видят
// тот же стол, те же панели и тот же тап. Новые темы добавляются сюда же, и для
// каждой обязателен unlocked_by — «трофей», а не витрина деталей.
//
// Что НЕ входит в тему: содержание игры (механики, дроп, цены). Тема — чистая
// косметика: она не даёт бонусов к доходу и не влияет на прогресс.
// ============================================================================

import { getBaseTheme, type BaseThemeConfig } from './themes.config';

/** Чем тема открывается. Пока в игре есть только один вариант — уровень. */
export type ThemeUnlockType = 'level' | 'achievement' | 'collection';

export interface ThemeUnlock {
  type: ThemeUnlockType;
  /** Для type='level': минимальный уровень игрока. */
  level?: number;
  /** Для type='achievement' | 'collection': ключ достижения/коллекции. */
  key?: string;
}

export interface ThemeDefinition {
  /** Стабильный ключ в сейве игрока (stats.themeId). Никогда не переименовывается. */
  id: string;
  name: string;
  /** Основной акцент: кнопки, подписи, свечение. */
  palettePrimary: string;
  /** Второй акцент: рамки, вторичные действия. */
  paletteSecondary: string;
  /** Третичный акцент: редкости, «элитные» элементы. */
  paletteAccent: string;
  /**
   * Фоновая сцена темы. `null` — тема живёт на эволюционирующем столе
   * (арт меняется по этапам, см. DESK_STAGES), а не на одной картинке.
   */
  backgroundAsset: string | null;
  /** Процедурный пресет тапа (см. src/lib/sound.ts): 'tap-default'. */
  soundTap: string;
  /** Условие открытия. Единственный путь получить тему — выполнить его. */
  unlockedBy: ThemeUnlock;
  /**
   * Внутренний слой рендера: форма панелей, свечение, скан-линии, виньетка.
   * Тема — это не только три цвета, но и характер интерфейса.
   */
  rendering: BaseThemeConfig;
}

/** Единственная тема по умолчанию; ключ лежит в stats.themeId. */
export const MIAMI_DESK_THEME_ID = 'miami_desk';

const miamiDesk = getBaseTheme('classic');

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: MIAMI_DESK_THEME_ID,
    name: 'Miami Desk',
    // Палитра выведена из текущего дефолтного вида, а не продублирована
    // литералами: одна точка правды — характер интерфейса в themes.config.
    palettePrimary: miamiDesk.palette.cyan,
    paletteSecondary: miamiDesk.palette.magenta,
    paletteAccent: miamiDesk.palette.purple,
    backgroundAsset: null,
    soundTap: 'tap-default',
    unlockedBy: { type: 'level', level: 1 },
    rendering: miamiDesk,
  },
];

export const DEFAULT_THEME_ID = MIAMI_DESK_THEME_ID;

/** Тема по ключу; неизвестный/пустой ключ — дефолт (а не пустой экран). */
export function getTheme(id?: string | null): ThemeDefinition {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}

/** Нормализация ключа из сейва: мусор не должен включать «никакую» тему. */
export function normalizeThemeId(raw: unknown): string {
  return typeof raw === 'string' && THEMES.some((theme) => theme.id === raw) ? raw : DEFAULT_THEME_ID;
}

/**
 * Открыта ли тема. Дефолтная открыта всем; остальные ждут своего условия.
 * Достижения/коллекции проверяются по спискам ключей, уровень — по числу.
 */
export function isThemeUnlocked(
  theme: ThemeDefinition,
  ctx: { level: number; achievements?: readonly string[]; collection?: readonly string[] }
): boolean {
  const rule = theme.unlockedBy;
  if (rule.type === 'level') return ctx.level >= (rule.level ?? 1);
  if (rule.type === 'achievement') return Boolean(rule.key && ctx.achievements?.includes(rule.key));
  return Boolean(rule.key && ctx.collection?.includes(rule.key));
}
