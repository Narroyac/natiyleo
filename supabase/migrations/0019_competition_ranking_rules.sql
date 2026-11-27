-- Pasaporte de Boda — Nati & Leo
-- Reglas de clasificación (sustituyen a las de 0004):
--   1) más estampillas válidas primero (prioridad absoluta);
--   2) con la misma cantidad, gana quien obtuvo su ÚLTIMA estampilla antes
--      (submissions.created_at, asignado por el servidor, precisión completa).
-- No hay que completar el pasaporte para ganar y solo existe un ganador: el 1.º,
-- confirmado cuando el tiempo termina. Solo cuentan las estampillas obtenidas
-- hasta el límite. Es la misma regla que public/assets/js/podio-state.js
-- (buildRanking), que usan el podio en vivo y el panel admin.
--
-- get_guest_rank conserva su firma (para no romper clientes ya desplegados):
--   completed       → tiene al menos una estampilla válida
--   rank            → puesto actual con la regla anterior (empates exactos comparten puesto)
--   prize_eligible  → true SOLO si el tiempo ya terminó y es el 1.º
--   prize_winners_count → siempre 1

create or replace function get_guest_rank(p_code text)
returns table (completed boolean, rank int, prize_eligible boolean, prize_winners_count int)
language plpgsql security definer set search_path = public as $$
declare
  v_guest uuid;
  v_started timestamptz;
  v_paused timestamptz;
  v_deadline timestamptz;
  v_ended boolean;
  v_stamps int;
  v_rank int;
begin
  select id into v_guest from guests where code = upper(trim(p_code));

  select challenge_started_at, challenge_paused_at,
         challenge_started_at + make_interval(mins => coalesce(challenge_duration_minutes, 0))
                              + make_interval(secs => coalesce(challenge_extra_seconds, 0))
    into v_started, v_paused, v_deadline
    from app_config;

  v_ended := v_started is not null and coalesce(v_paused, now()) >= v_deadline;

  with agg as (
    select guest_id, count(*) as n, max(created_at) as last_at
      from submissions
     where not v_ended or created_at <= v_deadline
     group by guest_id
  ), me as (
    select * from agg where guest_id = v_guest
  )
  select me.n::int,
         (select count(*) from agg o where o.n > me.n or (o.n = me.n and o.last_at < me.last_at))::int + 1
    into v_stamps, v_rank
    from me;

  if v_stamps is null then
    return query select false, null::int, false, 1;
  else
    return query select true, v_rank, (v_ended and v_rank = 1), 1;
  end if;
end $$;
grant execute on function get_guest_rank(text) to anon;
