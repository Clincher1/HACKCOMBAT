-- ============================================================================
-- ECONOMY_V2: разовый сброс накопленного (правка А, 29.11.2026)
-- ----------------------------------------------------------------------------
-- Обычно этот сброс НЕ НУЖЕН: при первом /api/init после включения ECONOMY_V2
-- сервер сам приводит аккаунт к стартовому экономическому состоянию один раз
-- (см. applyEconomyV2Reset в api/_lib/gameEngine.ts, маркер stats.economyV2Reset).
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
begin
  return query
  with target as (
    update players p
       set data = 250,
           crypto = 5,
           cards = '{}'::jsonb,
           stats = coalesce(p.stats, '{}'::jsonb)
                   || jsonb_build_object('economyV2Reset', true, 'economyV2ResetAt', v_now)
                   || jsonb_build_object('pendingOffline', null, 'cpuOff', '[]'::jsonb)
     where p.tg_id = p_tg_id
    returning p.id, p.data, p.cards, p.stats
  )
  select target.id,
         target.data,
         coalesce(jsonb_array_length(jsonb_path_query_array(target.cards, '$.*')), 0),
         v_now
    from target;

  -- Контракты «в полёте» исчезают вместе с деньгами: они уже оплачены старым
  -- взносом и ссылались бы на награду старой кривой.
  delete from missions m
   using players p
   where m.player_id = p.id
     and p.tg_id = p_tg_id
     and m.status = 'active';
end;
$$;

revoke all on function public.economy_v2_reset_player(bigint) from public;
grant execute on function public.economy_v2_reset_player(bigint) to service_role;
