-- Automação Wallapop: o país da seleção pode estar escrito noutra língua no anúncio
-- (ex.: "Rodri Hernández Espanha" no Wallapop, "Rodri Hernández Spain" no site).
-- Quando o nome não bate exatamente, o resolver experimenta o país na outra língua (PT <-> EN).
-- Aplicado em 01/12/2026 (cópia da versão anterior: backup_wallapop_resolver_titulo_2026_12_01).

create or replace function public.nome_figura_variantes_pais(p_nome text)
returns text[] language plpgsql immutable set search_path to 'public' as $$
declare
  v_pares text[][] := array[
    ['Espanha','Spain'],['França','France'],['Brasil','Brazil'],['Croácia','Croatia'],['Alemanha','Germany'],
    ['Itália','Italy'],['Inglaterra','England'],['Holanda','Netherlands'],['Bélgica','Belgium'],['Noruega','Norway'],
    ['Polónia','Poland'],['Uruguai','Uruguay'],['Colômbia','Colombia'],['Egito','Egypt'],['Marrocos','Morocco'],
    ['Suécia','Sweden'],['Dinamarca','Denmark'],['Suíça','Switzerland'],['Escócia','Scotland'],['Gales','Wales'],
    ['México','Mexico'],['Japão','Japan'],['Coreia do Sul','South Korea'],['Coreia','Korea'],['Argélia','Algeria'],
    ['Camarões','Cameroon'],['Gana','Ghana'],['Nigéria','Nigeria'],['Sérvia','Serbia'],['Turquia','Turkey'],
    ['Áustria','Austria'],['Irlanda','Ireland'],['Grécia','Greece'],['Rússia','Russia'],['Ucrânia','Ukraine']];
  v_pt text; v_en text; i int;
  v_out text[] := '{}';
  v_a text := p_nome; v_b text := p_nome;
begin
  for i in 1 .. array_length(v_pares, 1) loop
    v_pt := v_pares[i][1]; v_en := v_pares[i][2];
    v_a := regexp_replace(v_a, '(^|\s)' || v_pt || '($|\s)', '\1' || v_en || '\2', 'gi');
    v_b := regexp_replace(v_b, '(^|\s)' || v_en || '($|\s)', '\1' || v_pt || '\2', 'gi');
  end loop;
  if v_a <> p_nome then v_out := v_out || v_a; end if;
  if v_b <> p_nome and v_b <> v_a then v_out := v_out || v_b; end if;
  return v_out;
end $$;

-- No wallapop_resolver_titulo, logo a seguir à procura pelo nome exato, foi acrescentado:
--
--   select count(*) into v_n from produtos where lower(nome) = lower(v_nome);
--   if v_n = 0 then
--     -- País da seleção escrito na outra língua.
--     declare v_var text;
--     begin
--       foreach v_var in array nome_figura_variantes_pais(v_nome) loop
--         select count(*) into v_n from produtos where lower(nome) = lower(v_var);
--         if v_n = 1 then
--           select id into v_id from produtos where lower(nome) = lower(v_var);
--           return jsonb_build_object('id', v_id, 'nome', v_var, 'aviso', null);
--         end if;
--       end loop;
--       v_n := 0;
--     end;
--   end if;
--   if v_n = 1 then ... (resto igual)
