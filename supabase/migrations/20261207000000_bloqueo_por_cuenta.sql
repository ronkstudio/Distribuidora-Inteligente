-- =============================================================================
-- Una distribuidora "suspendida" o "de baja" (panel de la plataforma) queda
-- bloqueada: su equipo no lee ni guarda datos, no sube archivos y sus comercios
-- no compran por el portal. Los datos no se borran: al reactivarla, vuelve todo.
--
-- Sigue pudiendo ver que pertenece a la distribuidora (para mostrarle el aviso)
-- y su estado (estado_cuenta). El portal pregunta portal_disponible.
-- =============================================================================

begin;

create function private.company_blocked(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.platform_accounts a
     where a.company_id = cid and a.status in ('suspendida', 'baja')
  );
$$;

-- Pertenencia sin mirar el estado de la cuenta: solo para ver la distribuidora y el equipo.
create function private.is_member_any(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
    where m.company_id = cid and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
    where m.company_id = cid and m.user_id = (select auth.uid())
  ) and not private.company_blocked(cid);
$$;

create or replace function private.has_role(cid uuid, roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
    where m.company_id = cid and m.user_id = (select auth.uid()) and m.role = any (roles)
  ) and not private.company_blocked(cid);
$$;

create or replace function private.my_role(cid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.company_members m
   where m.company_id = cid and m.user_id = (select auth.uid()) and not private.company_blocked(cid);
$$;

create or replace function private.is_client_member(cid uuid, client text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.client_members cm
    join public.clients c on c.company_id = cm.company_id and c.id = cm.client_id and c.active
    where cm.company_id = cid and cm.client_id = client and cm.user_id = (select auth.uid())
  ) and not private.company_blocked(cid);
$$;

-- Archivos: la carpeta es el id de la distribuidora (se compara como texto).
create or replace function private.member_of_path(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
     where m.company_id::text = split_part(path, '/', 1) and m.user_id = (select auth.uid())
  ) and not exists (
    select 1 from private.platform_accounts a
     where a.company_id::text = split_part(path, '/', 1) and a.status in ('suspendida', 'baja')
  );
$$;

create or replace function private.admin_of_path(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
     where m.company_id::text = split_part(path, '/', 1) and m.user_id = (select auth.uid())
       and m.role in ('dueno', 'administracion')
  ) and not exists (
    select 1 from private.platform_accounts a
     where a.company_id::text = split_part(path, '/', 1) and a.status in ('suspendida', 'baja')
  );
$$;

-- La distribuidora y el equipo se siguen viendo (para el aviso y para poder salir).
drop policy "miembros ven su distribuidora" on public.companies;
create policy "miembros ven su distribuidora" on public.companies
  for select to authenticated using (private.is_member_any(id));
drop policy "miembros ven al equipo" on public.company_members;
create policy "miembros ven al equipo" on public.company_members
  for select to authenticated using (private.is_member_any(company_id));

-- Estado de la cuenta, para su propio equipo: prueba, activa, suspendida o baja.
create function public.estado_cuenta(p_company uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when private.is_member_any(p_company) then
    coalesce((select a.status from private.platform_accounts a where a.company_id = p_company), 'prueba')
  end;
$$;

-- Para el portal: ¿la distribuidora está recibiendo pedidos?
create function public.portal_disponible(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not private.company_blocked(p_company);
$$;

-- Al cambiar el estado, los paneles abiertos se enteran (vuelven a leer).
create or replace function public.plataforma_guardar_cuenta(
  p_company uuid, p_status text, p_monthly_fee numeric, p_trial_until date, p_notes text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.exigir_admin_plataforma();
  if not exists (select 1 from public.companies where id = p_company) then
    raise exception 'La distribuidora no existe';
  end if;
  insert into private.platform_accounts (company_id, status, monthly_fee, trial_until, notes, updated_at)
  values (p_company, p_status, coalesce(p_monthly_fee, 0), p_trial_until, coalesce(p_notes, ''), now())
  on conflict (company_id) do update
    set status = excluded.status, monthly_fee = excluded.monthly_fee, trial_until = excluded.trial_until,
        notes = excluded.notes, updated_at = now();
  perform private.touch_company(p_company);
end $$;

revoke execute on function private.company_blocked(uuid), private.is_member_any(uuid), public.estado_cuenta(uuid), public.portal_disponible(uuid) from public, anon;
grant execute on function private.company_blocked(uuid), private.is_member_any(uuid), public.estado_cuenta(uuid), public.portal_disponible(uuid) to authenticated;

commit;
