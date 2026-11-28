-- 024_weekly_goals.sql — «Недельные задания»: атомарный сбор, источник дропа `weekly`, трофей
--
-- Зачем миграция (и почему она одна в пакете E)
--   • `item_drops.source` разрешает ('hack','mission','level','daily'), а предмет
--     за полный сбор недели и крипто-чип-трофей пишутся с source='weekly' —
--     отдельный источник, по которому видно происхождение в журнале и в QA.
--   • Сбор награды обязан быть атомарным: неделя + готовность + claimed + Chips/
--     Crypto + предмет + инкремент накопительного счётчика трофея и выдача чипа
--     на 10-м задании — всё в одной транзакции. В Lambda это были бы 3–4 записи
--     и окно, в котором падение процесса «съедало» покупку или дублировало чип.
--
-- Строго аддитивно (README миграций):
--   • DROP CONSTRAINT IF EXISTS + ADD CONSTRAINT с расширенным списком — данные
--     не читаются и не переписываются, старые источники по-прежнему проходят;
--   • `grant_item` пересоздаётся через CREATE OR REPLACE с тем же контрактом,
--     добавлен только 'weekly';
--   • новых таблиц и колонок нет: состояние недели и счётчик трофея живут в
--     существующем players.stats jsonb, старые сейвы читаются без правок.

BEGIN;

-- ── 1. Расширяем CHECK источника дропа ──────────────────────────────────────
ALTER TABLE public.item_drops DROP CONSTRAINT IF EXISTS item_drops_source_check;
ALTER TABLE public.item_drops
  ADD CONSTRAINT item_drops_source_check
  CHECK (source IN ('hack', 'mission', 'level', 'daily', 'weekly'));

COMMENT ON CONSTRAINT item_drops_source_check ON public.item_drops IS
  'Источник дропа: взлом / контракт / уровень / цели дня (daily, 023) / недельные (weekly, 024).';

-- ── 2. grant_item принимает 'weekly' ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.grant_item(
  p_player_id uuid,
  p_item_key text,
  p_source text,
  p_outcome text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_qty integer;
BEGIN
  IF p_player_id IS NULL THEN
    RAISE EXCEPTION 'GRANT_ITEM_NO_PLAYER';
  END IF;
  IF p_item_key IS NULL OR btrim(p_item_key) = '' OR char_length(p_item_key) > 120 THEN
    RAISE EXCEPTION 'GRANT_ITEM_INVALID_KEY';
  END IF;
  IF p_source IS NULL OR p_source NOT IN ('hack', 'mission', 'level', 'daily', 'weekly') THEN
    RAISE EXCEPTION 'GRANT_ITEM_INVALID_SOURCE';
  END IF;

  INSERT INTO public.player_items (player_id, item_key, qty)
  VALUES (p_player_id, p_item_key, 1)
  ON CONFLICT (player_id, item_key)
  DO UPDATE SET qty = public.player_items.qty + 1,
                updated_at = now()
  RETURNING qty INTO v_qty;

  INSERT INTO public.item_drops (player_id, item_key, source, outcome)
  VALUES (p_player_id, p_item_key, p_source, NULLIF(btrim(coalesce(p_outcome, '')), ''));

  RETURN v_qty;
END;
$$;

-- ── 3. Атомарный сбор награды за недельную цель ─────────────────────────────
-- Порядок в одной транзакции:
--   1) players FOR UPDATE — два параллельных claim сериализуются, второй видит
--      проставленный claimed и падает, награду не выдаёт;
--   2) проверяем неделю (weekKey), готовность и отсутствие отметки;
--   3) начисляем Chips/Crypto, помечаем цель забранной, инкрементим
--      накопительный счётчик weeklyGoalsDone (не сбрасывается со сменой недели);
--   4) если собраны все три цели — выдаём предмет через grant_item('weekly');
--   5) если счётчик дошёл до p_trophy_at и крипто-чипа ещё нет — выдаём чип в
--      ТОЙ ЖЕ транзакции. Условие «предмета нет» делает выдачу идемпотентной:
--      дубликат пассива не появится, повторный трофей не выдастся.
-- Награда передаётся из серверного кода, но ограничена сверху: скомпрометированный
-- клиент не может прислать 10^9 Чипов.
CREATE OR REPLACE FUNCTION public.claim_weekly_goal(
  p_player_id uuid,
  p_goal_index integer,
  p_chips integer,
  p_crypto integer,
  p_item_key text,
  p_week text,
  p_trophy_item_key text,
  p_trophy_at integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.players%ROWTYPE;
  v_goals jsonb;
  v_goal jsonb;
  v_new_goals jsonb;
  v_target integer;
  v_progress integer;
  v_key text;
  v_full boolean;
  v_qty integer := NULL;
  v_chips integer;
  v_crypto integer;
  v_done_before integer;
  v_done_after integer;
  v_trophy_at integer;
  v_trophy_key text;
  v_trophy_qty integer := NULL;
  v_owns_trophy boolean := false;
BEGIN
  IF p_player_id IS NULL THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_NO_PLAYER';
  END IF;
  IF p_goal_index IS NULL OR p_goal_index < 0 OR p_goal_index > 2 THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_INDEX';
  END IF;
  IF p_chips IS NULL OR p_chips < 0 OR p_chips > 20 THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_REWARD';
  END IF;
  IF p_crypto IS NULL OR p_crypto < 0 OR p_crypto > 5 THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_REWARD';
  END IF;

  v_trophy_at := coalesce(p_trophy_at, 10);
  IF v_trophy_at < 1 OR v_trophy_at > 100 THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_REWARD';
  END IF;
  v_trophy_key := NULLIF(btrim(coalesce(p_trophy_item_key, '')), '');

  -- Блокировка строки: именно она делает «два параллельных claim» безопасными.
  SELECT * INTO v_row FROM public.players WHERE id = p_player_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_NO_PLAYER';
  END IF;

  IF v_row.stats IS NULL
     OR jsonb_typeof(v_row.stats -> 'weeklyGoals') <> 'object'
     OR coalesce(v_row.stats -> 'weeklyGoals' ->> 'version', '') <> '1' THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_NO_BOARD';
  END IF;
  IF coalesce(v_row.stats -> 'weeklyGoals' ->> 'weekKey', '') <> coalesce(p_week, '') THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_WEEK_CHANGED';
  END IF;

  v_goals := v_row.stats -> 'weeklyGoals' -> 'goals';
  IF v_goals IS NULL OR jsonb_typeof(v_goals) <> 'array' OR jsonb_array_length(v_goals) <> 3 THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_NO_BOARD';
  END IF;

  v_goal := v_goals -> p_goal_index;
  IF v_goal IS NULL OR jsonb_typeof(v_goal) <> 'object' THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_INDEX';
  END IF;
  IF coalesce((v_goal ->> 'claimed')::boolean, false) THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_ALREADY_CLAIMED';
  END IF;

  v_target := coalesce((v_goal ->> 'target')::integer, 0);
  v_progress := coalesce((v_goal ->> 'progress')::integer, 0);
  IF v_target <= 0 OR v_progress < v_target THEN
    RAISE EXCEPTION 'WEEKLY_GOAL_NOT_READY';
  END IF;
  v_key := v_goal ->> 'key';

  -- Полный сбор = все остальные цели уже забраны (индекс массива 0-based).
  SELECT NOT EXISTS (
    SELECT 1
      FROM jsonb_array_elements(v_goals) WITH ORDINALITY AS g(elem, idx)
     WHERE (idx - 1) <> p_goal_index
       AND coalesce((elem ->> 'claimed')::boolean, false) = false
  ) INTO v_full;

  v_new_goals := jsonb_set(v_goals, ARRAY[p_goal_index::text, 'claimed'], 'true'::jsonb, false);
  v_done_before := greatest(
    0,
    least(v_trophy_at, coalesce(nullif(v_row.stats ->> 'weeklyGoalsDone', '')::integer, 0))
  );
  v_done_after := least(v_trophy_at, v_done_before + 1);

  IF v_full AND p_item_key IS NOT NULL AND btrim(p_item_key) <> '' THEN
    -- Та же транзакция: если выдача упадёт, сбор цели тоже откатится.
    v_qty := public.grant_item(p_player_id, p_item_key, 'weekly', 'full_collect');
  END IF;

  -- Трофей: только на пороге и только если предмета ещё нет. Проверка владения
  -- внутри транзакции, поэтому гонка двух claim не выдаст два чипа.
  IF v_trophy_key IS NOT NULL AND v_done_after >= v_trophy_at THEN
    SELECT coalesce(qty, 0) > 0 INTO v_owns_trophy
      FROM public.player_items
     WHERE player_id = p_player_id AND item_key = v_trophy_key;
    IF NOT coalesce(v_owns_trophy, false) THEN
      v_trophy_qty := public.grant_item(p_player_id, v_trophy_key, 'weekly', 'trophy_weekly');
    END IF;
  END IF;

  UPDATE public.players
     SET chips = coalesce(chips, 0) + p_chips,
         crypto = coalesce(crypto, 0) + p_crypto,
         stats = jsonb_set(
           jsonb_set(stats, '{weeklyGoals,goals}', v_new_goals, false),
           '{weeklyGoalsDone}',
           to_jsonb(v_done_after),
           true
         )
   WHERE id = p_player_id
   RETURNING chips, crypto INTO v_chips, v_crypto;

  RETURN jsonb_build_object(
    'goal_index', p_goal_index,
    'goal_key', v_key,
    'chips_delta', p_chips,
    'crypto_delta', p_crypto,
    'chips', v_chips,
    'crypto', v_crypto,
    'goals', v_new_goals,
    'full_collect', v_full,
    'weekly_goals_done', v_done_after,
    'item_key', CASE WHEN v_qty IS NULL THEN NULL ELSE p_item_key END,
    'item_qty', v_qty,
    'trophy_item_key', CASE WHEN v_trophy_qty IS NULL THEN NULL ELSE v_trophy_key END,
    'trophy_item_qty', v_trophy_qty
  );
END;
$$;

COMMENT ON FUNCTION public.claim_weekly_goal(uuid, integer, integer, integer, text, text, text, integer) IS
  'Атомарно забирает награду за недельную цель: FOR UPDATE, проверка недели/готовности/claimed, Chips+Crypto, предмет за полный сбор и трофей на пороге.';

-- ── 4. Права: только серверный service-role ─────────────────────────────────
REVOKE ALL ON FUNCTION public.claim_weekly_goal(uuid, integer, integer, integer, text, text, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_weekly_goal(uuid, integer, integer, integer, text, text, text, integer)
  TO service_role;
REVOKE ALL ON FUNCTION public.grant_item(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_item(uuid, text, text, text) TO service_role;

-- ── 5. Самопроверка ─────────────────────────────────────────────────────────
DO $$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'public.item_drops'::regclass
     AND conname = 'item_drops_source_check';
  IF v_def IS NULL OR position('weekly' in v_def) = 0 THEN
    RAISE EXCEPTION 'MIGRATION_024_SOURCE_CHECK_MISSING';
  END IF;
  IF to_regprocedure('public.claim_weekly_goal(uuid,integer,integer,integer,text,text,text,integer)') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_024_CLAIM_MISSING';
  END IF;
  IF to_regprocedure('public.grant_item(uuid,text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_024_GRANT_MISSING';
  END IF;
END;
$$;

COMMIT;
