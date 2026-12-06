-- Reserva atômica dos lembretes push: impede duas execuções do cron de enviarem
-- o mesmo lembrete simultaneamente. Só reserva lembretes com dispositivo inscrito.
create or replace function public.lembretes_reservar_push(p_limite integer default 200)
returns setof public.lembretes
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidatos as (
    select l.id
    from public.lembretes l
    where l.canal = 'app'
      and l.status = 'pendente'
      and l.disparar_em <= now()
      and l.tentativas < 3
      and l.updated_at <= now() - interval '5 minutes'
      and exists (
        select 1
        from public.push_subscriptions ps
        where ps.user_id = l.user_id
      )
    order by l.disparar_em
    limit least(greatest(coalesce(p_limite, 200), 1), 200)
    for update skip locked
  )
  update public.lembretes l
  set tentativas = l.tentativas + 1,
      updated_at = now()
  from candidatos c
  where l.id = c.id
  returning l.*;
end;
$$;

revoke all on function public.lembretes_reservar_push(integer) from public, anon, authenticated;
grant execute on function public.lembretes_reservar_push(integer) to service_role;

-- Estas funções só devem ser executadas pelos triggers associados às tabelas.
-- Revogar EXECUTE não remove nem desativa os triggers.
revoke execute on function public.lembretes_sync_compromisso() from public, anon, authenticated;
revoke execute on function public.lembretes_sync_tarefa() from public, anon, authenticated;
