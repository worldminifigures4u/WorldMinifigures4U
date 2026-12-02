-- 01/12/2026: no site, como no todocoleccion, o caixote recebido NÃO põe figuras à venda.
-- Uma figura só fica à venda quando dá entrada no stock e o stock passa a positivo (receber_stock_fornecedor_admin).
-- Cópias das versões anteriores: backup_<função>_2026_12_01. Figuras tiradas de venda: backup_ativo_caixote_2026_12_01 (45).
--
-- 1) fornecedores_caixote_deu_entrada (trigger em encomendas_fornecedores): passar a "Caixote recebido" já não ativa
--    figuras sem stock. Ao sair de "Caixote recebido" (deu entrada), as que continuem sem stock saem de venda.
-- 2) Removido o trigger trg_produtos_manter_ativo_caixote: uma venda que deixa o stock a 0 tira a figura de venda,
--    mesmo havendo unidades num caixote por dar entrada.
-- 3) todocoleccion_acertar_lotes (cron de 15 em 15 min): deixou de reativar figuras por causa do caixote; só acerta lotes.
-- 4) stock_para_venda(id) = greatest(stock, 0) (já não soma o caixote).
-- 5) criar_encomenda_com_stock (checkout do site): valida só com o stock (antes: stock + caixote_a_receber).

create or replace function public.fornecedores_caixote_deu_entrada()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_ids jsonb;
begin
  if new.estado is not distinct from old.estado then return new; end if;
  select coalesce(jsonb_agg(distinct (i->>'id')::bigint), '[]'::jsonb) into v_ids
    from jsonb_array_elements(coalesce(new.itens,'[]'::jsonb)) i where (i->>'id') ~ '^\d+$';

  if old.estado = 'Caixote recebido' then
    update produtos p set ativo = false
     where p.id in (select jsonb_array_elements_text(v_ids)::bigint)
       and coalesce(p.stock, 0) <= 0 and coalesce(p.ativo, true);
  end if;

  if (new.estado = 'Caixote recebido' or old.estado = 'Caixote recebido') and jsonb_array_length(v_ids) > 0 then
    begin
      perform todocoleccion_disparar(jsonb_build_object('acao','sincronizar_estado','produtos', v_ids));
    exception when others then
      raise warning 'todocoleccion: sincronização do caixote falhou: %', sqlerrm;
    end;
  end if;
  return new;
end $$;

drop trigger if exists trg_produtos_manter_ativo_caixote on public.produtos;

create or replace function public.todocoleccion_acertar_lotes(p_max integer default 15)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_ids jsonb; v_total int;
begin
  select count(*) into v_total from todocoleccion_lotes_sincronizar_v2(null);
  if v_total = 0 then return jsonb_build_object('por_acertar', 0); end if;
  select jsonb_agg(produto_id) into v_ids from (
    select distinct l.produto_id from todocoleccion_lotes_sincronizar_v2(null) s
      join todocoleccion_lotes l on l.id = s.id limit p_max) t;
  perform todocoleccion_disparar(jsonb_build_object('acao','sincronizar_estado','produtos', v_ids));
  return jsonb_build_object('por_acertar', v_total, 'enviados', jsonb_array_length(v_ids));
end $$;

create or replace function public.stock_para_venda(p_id bigint)
returns integer language sql stable security definer set search_path to 'public' as $$
  select greatest(coalesce(p.stock,0), 0) from produtos p where p.id = p_id;
$$;

-- criar_encomenda_com_stock: na validação, "v_produto.stock + caixote_a_receber(v_item.id_produto)" passou a "v_produto.stock".

-- 02/12/2026: EX passou a ser uma característica separada do estado atual.
-- Em produtos.fornecedores[<fornecedor>]: "ex": true = a figura é cara (o fornecedor cobra extra), independentemente
-- do estado (OS, Encomendada, Solicitada...). Uma figura pode ser "OS · EX".
-- Migração (cópia: backup_fornecedores_ex_2026_12_02): ex=true em todas as marcações com estado EX, nas strings "EX"
-- (convertidas em objeto) e nas que tiveram "ex" no histórico, exceto as que tiveram a marcação limpa à mão.
-- juntar_fornecedores_importacao: célula "EX" na importação liga "ex": true.
