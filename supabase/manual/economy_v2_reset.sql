-- ============================================================================
-- ECONOMY_V2: разовый сброс накопленного (правка А, 29.11.2026)
-- ----------------------------------------------------------------------------
-- Обычно этот сброс НЕ НУЖЕН: при первом /api/init после включения ECONOMY_V2
-- сервер сам приводит аккаунт к стартовому экономическому состоянию один раз
-- (см. applyEconomyV2Reset в api/_lib/gameEngine.ts, маркер stats.economyV2Reset).
--
-- Проверено 30.11.2026: карточки чистятся в таблице `cards`, колонки players.cards
-- в схеме нет (первая версия файла падала с 42703).
--
-- Этот файл — ручной вариант для случая, когда нужно обнулить конкретный
-- аккаунт ещё раз (например, повторно посмотреть первый час после правок
-- онбординга). Сохраняет уровень, XP, ачивки, чипы, косметику, команду,
-- питомцев, апгрейды «Базы» и сюжет — обнуляет только деньги и карточки.
--
-- ВАЖНО: файл лежит в supabase/manual, а НЕ в supabase/migrations — он не
-- применяется автоматически и не входит в историю миграций.
-- Запускать вручную:
--   select public.economy_v2_reset_player(6623819182);   -- tg_id владельца
-- ============================================================================

create or replace function public.economy_v2_reset_player(p_tg_id bigint)
returns table (player_id uuid, data_after numeric, cards_after integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_player uuid;
begin
  select p.id into v_player from players p where p.tg_id = p_tg_id;
  if v_player is null then
    return;
  end if;

  -- Карточки живут в отдельной таблице `cards` (player_id, card_key, level),
  -- а не в колонке players.cards — прежняя версия этой функции падала на
  -- `column "cards" does not exist`.
  delete from cards c where c.player_id = v_player;

  -- Контракты «в полёте» исчезают вместе с деньгами: они уже оплачены старым
  -- взносом и ссылались бы на награду старой кривой.
  delete from missions m where m.player_id = v_player and m.status = 'active';

  update players p
     set data = 250,
         crypto = 5,
         stats = coalesce(p.stats, '{}'::jsonb)
                 || jsonb_build_object('economyV2Reset', true, 'economyV2ResetAt', v_now)
                 || jsonb_build_object('pendingOffline', null, 'cpuOff', '[]'::jsonb)
   where p.id = v_player
  returning p.id, p.data into player_id, data_after;

  cards_after := 0;
  reset_at := v_now;
  return next;
end;
$$;

revoke all on function public.economy_v2_reset_player(bigint) from public;
grant execute on function public.economy_v2_reset_player(bigint) to service_role;
