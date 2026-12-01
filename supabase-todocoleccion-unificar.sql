-- Todocoleccion: compras do mesmo comprador unificadas num só pedido (29/11/2026).
-- O pedido absorvido deixa de aparecer na lista de pedidos e o detalhe devolve o pedido que fica (com "unified").
-- De 10 em 10 minutos, verifica as encomendas por pagar que deixaram de aparecer e, se foram unificadas,
-- junta as figuras na encomenda mais antiga (ligada ao pedido que fica) e cancela as outras sem repor stock.

alter table todocoleccion_encomendas drop constraint todocoleccion_encomendas_situacao_check;
alter table todocoleccion_encomendas add constraint todocoleccion_encomendas_situacao_check check (situacao = any (array['importada','ja_registada','anulada','erro','anulada_rever','anulacao_pendente','unificada']));

create or replace function public.todocoleccion_unificar_encomendas(p_destino bigint, p_origens bigint[])
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_ids bigint[];
  v_kept public.encomendas%rowtype;
  v_outra public.encomendas%rowtype;
  v_juntadas text[] := '{}';
  v_linha record;
  v_itens jsonb := '[]'::jsonb;
  v_comprador text;
begin
  -- Encomendas do admin ligadas aos pedidos envolvidos (destino incluído), só as ainda por pagar.
  select array_agg(distinct e.id order by e.id) into v_ids
    from todocoleccion_encomendas t join encomendas e on e.id = t.encomenda_id
   where t.id_order = any(array_append(p_origens, p_destino)) and e.estado = 'A aguardar pagamento';
  if v_ids is null or array_length(v_ids, 1) = 0 then
    return jsonb_build_object('sucesso', false, 'erro', 'sem_encomendas_por_pagar');
  end if;
  -- Fica a mais antiga (notas, ficheiros e mensagens já feitas).
  select * into v_kept from encomendas where id = v_ids[1] for update;
  for v_outra in select * from encomendas where id = any(v_ids[2:]) order by id for update loop
    update encomendas set produtos = coalesce(produtos, '[]'::jsonb) || coalesce(v_outra.produtos, '[]'::jsonb),
           total = round((coalesce(total, 0) + coalesce(v_outra.total, 0) - coalesce(v_outra.portes, 0))::numeric, 2)
     where id = v_kept.id;
    update encomendas set estado = 'Cancelado', stock_reposto = true, referencia_externa = 'unificada-' || p_destino,
           notas_internas = trim(coalesce(notas_internas, '') || E'\nJuntada à ' || v_kept.codigo_encomenda
             || ' (compras unificadas no Todocoleccion). Figuras passaram para essa encomenda; stock não reposto.')
     where id = v_outra.id;
    v_juntadas := v_juntadas || v_outra.codigo_encomenda;
  end loop;
  update encomendas set referencia_externa = p_destino::text,
         notas_internas = case when array_length(v_juntadas, 1) > 0
           then trim(coalesce(notas_internas, '') || E'\nJuntada com ' || array_to_string(v_juntadas, ', ')
             || ' (compras unificadas no Todocoleccion, pedido ' || p_destino || ').') else notas_internas end
   where id = v_kept.id;

  -- Ligações às linhas do todocoleccion.
  for v_linha in select * from todocoleccion_encomendas where id_order = any(p_origens) and id_order <> p_destino loop
    v_itens := v_itens || coalesce(v_linha.itens, '[]'::jsonb);
    v_comprador := coalesce(v_comprador, v_linha.comprador);
  end loop;
  update todocoleccion_encomendas set situacao = 'unificada', encomenda_id = v_kept.id,
         erro = 'Unificada no Todocoleccion no pedido ' || p_destino || ' (' || v_kept.codigo_encomenda || ')'
   where id_order = any(p_origens) and id_order <> p_destino;
  if exists (select 1 from todocoleccion_encomendas where id_order = p_destino) then
    update todocoleccion_encomendas set encomenda_id = v_kept.id, situacao = 'importada' where id_order = p_destino;
  else
    insert into todocoleccion_encomendas (id_order, data_encomenda, total, comprador, estado_tc, encomenda_id, situacao, itens, visto_em)
    values (p_destino, now(), (select total from encomendas where id = v_kept.id), v_comprador, 'pending', v_kept.id, 'importada', v_itens, now());
  end if;
  return jsonb_build_object('sucesso', true, 'codigo', v_kept.codigo_encomenda, 'juntadas', to_jsonb(v_juntadas));
end $$;
revoke all on function public.todocoleccion_unificar_encomendas(bigint, bigint[]) from public, anon, authenticated;

create table if not exists public.todocoleccion_verif_unif (
  id_order bigint primary key,
  request_id bigint,
  pedido_em timestamptz not null default now()
);
alter table public.todocoleccion_verif_unif enable row level security;

create or replace function public.todocoleccion_verificar_unificacoes()
returns jsonb language plpgsql security definer set search_path to 'public', 'net' as $$
declare
  v_linha record;
  v_resp jsonb;
  v_destino bigint;
  v_grupos jsonb := '{}'::jsonb;
  v_k text;
  v_feitas jsonb := '[]'::jsonb;
  v_pedidos int := 0;
  v_ultimo timestamptz;
begin
  -- 1) Respostas dos pedidos de leitura feitos na volta anterior.
  for v_linha in
    select v.id_order, r.status_code, r.content
      from todocoleccion_verif_unif v join net._http_response r on r.id = v.request_id
     where v.request_id is not null
  loop
    begin
      v_resp := (v_linha.content::jsonb) -> 'resposta';
    exception when others then v_resp := null;
    end;
    update todocoleccion_verif_unif set request_id = null where id_order = v_linha.id_order;
    continue when v_resp is null;
    v_destino := nullif(v_resp->>'id', '')::bigint;
    if lower(coalesce(v_resp->>'unified', '')) = 'true' and v_destino is not null and v_destino <> v_linha.id_order then
      v_grupos := jsonb_set(v_grupos, array[v_destino::text],
        coalesce(v_grupos->v_destino::text, '[]'::jsonb) || to_jsonb(v_linha.id_order));
    end if;
  end loop;
  for v_k in select jsonb_object_keys(v_grupos) loop
    v_feitas := v_feitas || jsonb_build_object('destino', v_k, 'resultado',
      todocoleccion_unificar_encomendas(v_k::bigint,
        array(select (x)::bigint from jsonb_array_elements_text(v_grupos->v_k) x)));
  end loop;

  -- 2) Encomendas por pagar que não apareceram na última leitura da lista: pede o detalhe (no máximo 1x por hora cada).
  select max(visto_em) into v_ultimo from todocoleccion_encomendas;
  for v_linha in
    select t.id_order from todocoleccion_encomendas t join encomendas e on e.id = t.encomenda_id
     where t.situacao in ('importada', 'ja_registada') and e.estado = 'A aguardar pagamento'
       and coalesce(t.visto_em, t.criado_em) < v_ultimo - interval '5 minutes'
       and not exists (select 1 from todocoleccion_verif_unif v where v.id_order = t.id_order
                        and (v.request_id is not null or v.pedido_em > now() - interval '1 hour'))
     limit 20
  loop
    insert into todocoleccion_verif_unif (id_order, request_id, pedido_em)
    values (v_linha.id_order,
            todocoleccion_disparar(jsonb_build_object('acao', 'ler_encomendas_api', 'caminho', '/orders/' || v_linha.id_order)),
            now())
    on conflict (id_order) do update set request_id = excluded.request_id, pedido_em = excluded.pedido_em;
    v_pedidos := v_pedidos + 1;
  end loop;
  return jsonb_build_object('unificadas', v_feitas, 'pedidos_leitura', v_pedidos);
end $$;
revoke all on function public.todocoleccion_verificar_unificacoes() from public, anon, authenticated;

select cron.schedule('todocoleccion-unificacoes', '5,15,25,35,45,55 * * * *', 'select public.todocoleccion_verificar_unificacoes()');

-- Edge function "todocoleccion" (versão 41, 30/11/2026): na importação, uma encomenda por pagar só passa a "Pago"
-- quando o pagamento está confirmado no todocoleccion:
--   - cartão/Google Pay (psp) e PayPal: o todocoleccion marca "Pagado" e "Cobrado" sozinho;
--   - transferência/outras: o "Pagado" é o comprador a dizer que pagou; só conta com "Cobrado" (marcado pelo vendedor)
--     ou depois de enviado.
