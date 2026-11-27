-- Podio en vivo — estado de premiación sincronizado entre el panel admin y la
-- pantalla de proyección (pueden ser dispositivos distintos) y persistente
-- ante recargas. NO toca reglas de negocio (clasificación, desempate, ganador):
-- solo guarda "en qué momento de la presentación va la pantalla".
--
--   podium_stage:
--     'competing' → la pantalla muestra el estado derivado de la competencia
--                   (por defecto)
--     'results'   → presentar resultados definitivos (revela 2º y 3º)
--     'reveal'    → ganador revelado (pantalla final dedicada al ganador)
--   podium_celebration_nonce: se incrementa para repetir la celebración final.
--
-- Cubierto por las policies de app_config ya existentes (0001_init.sql).
alter table app_config
  add column if not exists podium_stage text not null default 'competing',
  add column if not exists podium_celebration_nonce int not null default 0;

alter table app_config
  drop constraint if exists app_config_podium_stage_check;
alter table app_config
  add constraint app_config_podium_stage_check
  check (podium_stage in ('competing', 'results', 'reveal'));
