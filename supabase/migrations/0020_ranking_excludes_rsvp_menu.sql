-- Pasaporte de Boda — Nati & Leo
-- Corrige 0019: los retos 1 (confirmar asistencia) y 2 (elegir menú) NO puntúan
-- en la competencia; la cuenta de estampillas empieza en el reto 3. Mismo
-- criterio que public/assets/js/podio-state.js (scoringChallenges).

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
    select s.guest_id, count(*) as n, max(s.created_at) as last_at
      from submissions s
      join challenges c on c.id = s.challenge_id
     where c.sort_order >= 3
       and (not v_ended or s.created_at <= v_deadline)
     group by s.guest_id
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
