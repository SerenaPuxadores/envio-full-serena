-- Faturamento Full: o programa Monitor AdSomos entrega a lista Conferido + "E-commerce - FULL" (antes só a extensão do Chrome).
create table if not exists private.monitor_leituras (nome text primary key, em timestamptz not null, n integer not null);

create or replace function public.full_fat_receber(p_key text, p_itens jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer; v_saiu integer; v_agora timestamptz := now();
begin
  perform private.check_sync_key(p_key);
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) > 4000 then
    raise exception 'lista invalida' using errcode = '22023';
  end if;
  insert into public.full_fat as f (pv, emissao, cliente, valor, pedido_web, ativo, visto_em)
  select distinct on (x.pv) x.pv, case when x.emissao ~ '^\d{4}-\d{2}-\d{2}' then left(x.emissao, 10)::date end, left(coalesce(x.cliente, ''), 120),
         coalesce(x.valor, 0), nullif(regexp_replace(coalesce(x.pw, ''), '\D', '', 'g'), ''), true, v_agora
    from jsonb_to_recordset(p_itens) as x(pv bigint, emissao text, cliente text, valor numeric, pw text)
   where x.pv > 0
  on conflict (pv) do update set emissao = excluded.emissao, cliente = excluded.cliente, valor = excluded.valor,
         pedido_web = excluded.pedido_web, ativo = true, visto_em = excluded.visto_em;
  get diagnostics v_n = row_count;
  -- deixou de estar Conferido na AdSomos: sai da lista (a marcada como faturada fica no filtro Faturados)
  update public.full_fat set ativo = false where ativo and visto_em is distinct from v_agora;
  get diagnostics v_saiu = row_count;
  insert into private.monitor_leituras (nome, em, n) values ('full_fat', v_agora, v_n)
  on conflict (nome) do update set em = excluded.em, n = excluded.n;
  return jsonb_build_object('gravados', v_n, 'saiu', v_saiu);
end $$;
revoke all on function public.full_fat_receber(text, jsonb) from public;
grant execute on function public.full_fat_receber(text, jsonb) to anon, authenticated, service_role;

create or replace function public.full_fat_leitura() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('em', em, 'n', n) from private.monitor_leituras where nome = 'full_fat'
$$;
revoke all on function public.full_fat_leitura() from public, anon, authenticated;
grant execute on function public.full_fat_leitura() to service_role;
