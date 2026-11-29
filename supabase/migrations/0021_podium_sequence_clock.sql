-- Pasaporte de Boda — Nati & Leo
-- Secuencia de premiación sincronizada entre pantallas.
--
--  · podium_stage_at: hora (del SERVIDOR) en que el operador inició la presentación.
--    Todas las pantallas calculan en qué fase de la secuencia están a partir de esta
--    hora, de modo que van sincronizadas y una recarga retoma la fase correcta sin
--    repetir la premiación ni adelantar la revelación.
--  · Guardia: no se puede iniciar una segunda premiación mientras hay una en curso
--    (o ya mostrada). Solo se permite competing → results|reveal y cualquier → competing.
--  · podium_server_time(): hora del servidor, para que cada pantalla corrija el desfase
--    de su propio reloj.

alter table app_config
  add column if not exists podium_stage_at timestamptz;

create or replace function app_config_podium_guard()
returns trigger language plpgsql as $$
begin
  if new.podium_stage is distinct from old.podium_stage then
    if old.podium_stage <> 'competing' and new.podium_stage <> 'competing' then
      -- results ↔ reveal: se ignora (hay que volver a la competencia antes de otra premiación)
      new.podium_stage := old.podium_stage;
    else
      new.podium_stage_at := now();
    end if;
  end if;
  return new;
end $$;

drop trigger if exists app_config_podium_guard on app_config;
create trigger app_config_podium_guard
  before update on app_config
  for each row execute function app_config_podium_guard();

create or replace function podium_server_time()
returns timestamptz language sql stable as $$ select now() $$;
grant execute on function podium_server_time() to anon, authenticated;
