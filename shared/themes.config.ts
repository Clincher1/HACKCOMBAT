// ============================================================================
// БАЗОВЫЕ ТЕМЫ (v3.6.1)
// ----------------------------------------------------------------------------
// Тема — это фундамент интерфейса: палитра, фон сцены, свечение И форма
// (радиусы, ушки на кнопке, цвет «плюсов»), поверх которого накладываются
// обычные скины (они остаются платными и с бонусами к тапу).
//
// Обе темы БЕСПЛАТНЫ и НЕ ДАЮТ бонусов к клику: это чистая косметика, чтобы
// выбор «классика / женская» не превращался в pay-to-win.
//
// Почему отдельный слой, а не ещё один SkinConfig:
//   скин поверх темы задаёт hue-rotate, и если у базы уже своя палитра,
//   двойной сдвиг даёт кашу. Поэтому у каждой темы есть themeOffset —
//   поправка, которая компенсирует базу и возвращает скину его задуманный вид.
//
// v1.7: наружу торчит ТЕМА (shared/theme.config.ts), а этот файл — её внутренний
// слой рендера: форма панелей, свечение, скан-линии и виньетка. Выбор базы в UI
// убран: игрок не собирает стиль из деталей, тема задаёт всё сразу.
// ============================================================================

export type BaseThemeKey = 'classic' | 'neon' | 'femme';

export interface BaseThemeConfig {
  key: BaseThemeKey;
  name: string;
  tagline: string;
  /** Бесплатна ли тема (обе бесплатные — поле на будущее, если появятся платные). */
  free: boolean;
  /** Глиф для превью-карточки в модалке скинов. */
  glyph: string;
  /** Цвета превью (градиент карточки). */
  previewFrom: string;
  previewTo: string;
  /** Палитра интерфейса — то, что уходит в CSS-переменные. */
  palette: {
    cyan: string;
    magenta: string;
    green: string;
    purple: string;
    panel: string;
    panelDeep: string;
    bg: string;
    text: string;
    textMuted: string;
    /** Тёмный текст, который читается на основном акценте (кнопки, бейджи). */
    onPrimary?: string;
  };
  /** Мягкая вуаль поверх сцены — «температура» темы. */
  sceneVignette: string;
  /** Своя фоновая сцена (если нет — используется обычный эволюционирующий стол). */
  sceneUrl?: string;
  /**
   * Свои сцены по этапам эволюции (1/5/10/15/20/25/30).
   * v3.6.3: у женской темы рабочий стол растёт вместе с уровнем, как в классике,
   * а не показывает один и тот же арт на всех этапах.
   */
  stageScenes?: Record<string, string>;
  /** Превью-картинка для карточки темы в магазине (если нет — градиент). */
  previewImage?: string;
  /**
   * Форма интерфейса (v3.6.2). Это не просто палитра: тема может менять
   * геометрию и характер свечения, оставаясь в киберпанке.
   */
  ui: {
    /** Дополнительный радиус панелей в px — мягче силуэт. */
    radiusBoost: number;
    /** Ушки на главной кнопке HACK (игривый, но аккуратный акцент). */
    catEars: boolean;
    /** Градиент главной кнопки: от primary к accent темы. */
    buttonGradient: [string, string];
    /** Цвет «плюсов»/успеха: у женской темы мягкая мята вместо кислотного лайма. */
    successHex: string;
    /**
     * v5.0: скан-линии CRT и сетка фона — часть характера темы.
     * У тёплой «Сан-Мираж» их нет: это уютная комната, а не терминал.
     */
    scanlines?: boolean;
    /** Светящиеся пятна фона (два цвета). По умолчанию — акценты темы. */
    backgroundGlow?: [string, string];
  };
  /**
   * Поправка hue-rotate (в градусах) для скинов поверх этой темы.
   * Классика ничего не сдвигает — у неё 0.
   */
  themeOffset: number;
}

export const BASE_THEMES: BaseThemeConfig[] = [
  {
    // v5.0: ключ остаётся 'classic', потому что он уже лежит в сейвах игроков.
    // Меняется только внешность: тёплый южный вечер вместо холодного неона.
    key: 'classic',
    name: 'Сан-Мираж',
    tagline: 'Тёплый вечер, терракота и бирюза. Уютно, по-человечески, без неона.',
    free: true,
    glyph: '🌅',
    previewFrom: '#ff9a5a',
    previewTo: '#4ecdc4',
    palette: {
      cyan: '#ff9a5a', // основной акцент: тёплый янтарь (кнопки, подписи)
      magenta: '#4ecdc4', // второй акцент: морская бирюза
      green: '#a8d98a', // «успех»: мягкий шалфей вместо кислотного лайма
      purple: '#d8a7c4', // пыльная роза
      panel: '#221b16',
      panelDeep: '#14100d',
      bg: '#14100d',
      text: '#f7ede2',
      textMuted: '#bda998',
      onPrimary: '#26150a',
    },
    sceneVignette: 'rgba(255, 154, 90, 0.12)',
    ui: {
      radiusBoost: 8,
      catEars: false,
      buttonGradient: ['#ff9a5a', '#4ecdc4'],
      successHex: '#a8d98a',
      scanlines: false,
      backgroundGlow: ['#ff9a5a', '#4ecdc4'],
    },
    themeOffset: 0,
  },
  {
    // Прежняя кибер-классика — теперь выбор, а не навязанный стиль.
    key: 'neon',
    name: 'Неон-Сити',
    tagline: 'Та самая ночная матрица: циан, маджента, скан-линии. Для тех, кто скучает.',
    free: true,
    glyph: '🕶️',
    previewFrom: '#00f0ff',
    previewTo: '#ff00a0',
    palette: {
      cyan: '#00f0ff',
      magenta: '#ff00a0',
      green: '#7dff00',
      purple: '#c084fc',
      panel: '#10172e',
      panelDeep: '#0a0e1a',
      bg: '#0a0e1a',
      text: '#ffffff',
      textMuted: '#94a3b8',
      onPrimary: '#061018',
    },
    sceneVignette: 'rgba(0, 240, 255, 0.10)',
    ui: {
      radiusBoost: 0,
      catEars: false,
      buttonGradient: ['#00f0ff', '#ff00a0'],
      successHex: '#7dff00',
      scanlines: true,
      backgroundGlow: ['#00f0ff', '#ff00a0'],
    },
    themeOffset: 0,
  },
  {
    key: 'femme',
    name: 'Neon Muse',
    tagline: 'Розово-лавандовый неон, тёплая комнатная подсветка и Муза за столом.',
    free: true,
    glyph: '🌸',
    previewFrom: '#ff6fb5',
    previewTo: '#b06bff',
    palette: {
      cyan: '#ff6fb5', // основной акцент темы (кнопки, рамки, свечение)
      magenta: '#b06bff',
      green: '#7cf5c8', // «денёк» — мягкий мятный вместо кислотного лайма
      purple: '#e0a7ff',
      panel: '#171029',
      panelDeep: '#0d0918',
      bg: '#0d0918',
      text: '#ffffff',
      textMuted: '#b8a8cc',
      onPrimary: '#2a0d1d',
    },
    sceneVignette: 'rgba(255, 111, 181, 0.14)',
    sceneUrl: '/assets/themes/femme/stage-01.webp',
    previewImage: '/assets/themes/femme/stage-01.webp',
    stageScenes: {
      '1': '/assets/themes/femme/stage-01.webp',
      '5': '/assets/themes/femme/stage-05.webp',
      '10': '/assets/themes/femme/stage-10.webp',
      '15': '/assets/themes/femme/stage-15.webp',
      '20': '/assets/themes/femme/stage-20.webp',
      '25': '/assets/themes/femme/stage-25.webp',
      '30': '/assets/themes/femme/stage-30.webp',
    },
    ui: {
      radiusBoost: 6,
      catEars: true,
      buttonGradient: ['#ff8cc6', '#b06bff'],
      successHex: '#7cf5c8',
      scanlines: true,
      backgroundGlow: ['#ff6fb5', '#b06bff'],
    },
    // База уже смещена в розово-фиолетовый диапазон; при появлении платных
    // тем-баз здесь будет компенсация, чтобы скины не уезжали.
    themeOffset: 0,
  },
];

export const DEFAULT_BASE_THEME: BaseThemeKey = 'classic';

/**
 * Сцена темы для конкретного этапа эволюции стола.
 * Если у темы нет набора по этапам — берём единственную sceneUrl (поведение как раньше).
 */
export function getThemeScene(theme: BaseThemeConfig, stage: number): string | undefined {
  if (theme.stageScenes) return theme.stageScenes[String(stage)] ?? theme.sceneUrl;
  return theme.sceneUrl;
}

export function getBaseTheme(key: string | undefined | null): BaseThemeConfig {
  return BASE_THEMES.find((t) => t.key === key) ?? BASE_THEMES[0];
}

/**
 * Итоговый CSS-фильтр сцены: фильтр скина + поправка темы.
 * Для классики (offset 0) поведение 1:1 как раньше.
 */
export function composeSceneFilter(skinFilter: string, theme: BaseThemeConfig): string {
  const base = (skinFilter ?? 'none').trim();
  if (theme.themeOffset === 0) return base || 'none';
  const offset = `hue-rotate(${theme.themeOffset}deg)`;
  if (!base || base === 'none') return offset;
  return `${base} ${offset}`;
}
