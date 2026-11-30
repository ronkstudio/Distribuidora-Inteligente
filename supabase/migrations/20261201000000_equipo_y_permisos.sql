-- =============================================================================
-- Equipo y permisos por rol.
--
--   dueño           todo, incluido el equipo
--   administración  todo menos el equipo
--   depósito        prepara pedidos y mueve stock
--   chofer          entrega pedidos y registra cobros
--
-- Todos los miembros leen los datos de su distribuidora; lo que cambia según el rol
-- es qué pueden modificar, y lo controla la base (no la pantalla).
-- Las funciones del portal (security definer) no pasan por estas reglas de rol.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Escritura por rol
-- -----------------------------------------------------------------------------

create function private.is_admin(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role(cid, array['dueno', 'administracion']);
$$;

create function private.my_role(cid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.company_members m where m.company_id = cid and m.user_id = (select auth.uid());
$$;

grant execute on function private.is_admin(uuid), private.my_role(uuid) to authenticated;

-- Reemplaza "todo el equipo puede todo" por: todos leen, cada rol escribe lo suyo.
do $$
declare t text;
begin
  foreach t in array array[
    'categories', 'products', 'price_lists', 'price_list_prices', 'price_changes',
    'clients', 'client_members', 'orders', 'order_items', 'payments', 'inventory_movements'
  ] loop
    execute format('drop policy "solo el equipo de la distribuidora" on public.%I', t);
    execute format('create policy "el equipo lee" on public.%I for select to authenticated using (private.is_member(company_id))', t);
  end loop;

  -- Catálogo, precios, clientes y detalle de pedidos: dueño y administración.
  foreach t in array array[
    'categories', 'price_lists', 'price_list_prices', 'price_changes', 'clients', 'client_members', 'order_items'
  ] loop
    execute format('create policy "administración agrega" on public.%I for insert to authenticated with check (private.is_admin(company_id))', t);
    execute format('create policy "administración modifica" on public.%I for update to authenticated using (private.is_admin(company_id)) with check (private.is_admin(company_id))', t);
    execute format('create policy "administración borra" on public.%I for delete to authenticated using (private.is_admin(company_id))', t);
  end loop;

  -- Productos y pedidos: los crea y borra administración; los modifica todo el equipo
  -- (depósito y chofer solo en las columnas de su tarea, ver disparadores abajo).
  foreach t in array array['products', 'orders'] loop
    execute format('create policy "administración agrega" on public.%I for insert to authenticated with check (private.is_admin(company_id))', t);
    execute format('create policy "el equipo modifica" on public.%I for update to authenticated using (private.is_member(company_id)) with check (private.is_member(company_id))', t);
    execute format('create policy "administración borra" on public.%I for delete to authenticated using (private.is_admin(company_id))', t);
  end loop;
end $$;

-- Movimientos de stock: los registra todo el equipo; corregirlos o borrarlos, administración.
create policy "el equipo registra movimientos" on public.inventory_movements
  for insert to authenticated with check (private.is_member(company_id));
create policy "administración modifica" on public.inventory_movements
  for update to authenticated using (private.is_admin(company_id)) with check (private.is_admin(company_id));
create policy "administración borra" on public.inventory_movements
  for delete to authenticated using (private.is_admin(company_id));

-- Cobros: los registran administración y choferes; corregirlos o borrarlos, administración.
create policy "administración y choferes cobran" on public.payments
  for insert to authenticated with check (private.has_role(company_id, array['dueno', 'administracion', 'chofer']));
create policy "administración modifica" on public.payments
  for update to authenticated using (private.is_admin(company_id)) with check (private.is_admin(company_id));
create policy "administración borra" on public.payments
  for delete to authenticated using (private.is_admin(company_id));

-- Configuración de la distribuidora: dueño y administración (el equipo, solo el dueño).
drop policy "el dueño modifica su distribuidora" on public.companies;
create policy "administración modifica la distribuidora" on public.companies
  for update to authenticated using (private.is_admin(id)) with check (private.is_admin(id));

-- Depósito y chofer: solo las columnas de su tarea.
-- Sin "security definer": current_user tiene que ser quien hace el cambio.
create function private.limit_operational_update() returns trigger
language plpgsql set search_path = '' as $$
declare r text;
begin
  -- Solo para usuarios del panel; las funciones del portal y del sistema no pasan por acá.
  if current_user <> 'authenticated' then return new; end if;
  r := private.my_role(new.company_id);
  if r is null or r in ('dueno', 'administracion') then return new; end if;

  if tg_table_name = 'products' then
    if (to_jsonb(new) - array['stock', 'reserved', 'updated_at', 'rev'])
       is distinct from (to_jsonb(old) - array['stock', 'reserved', 'updated_at', 'rev']) then
      raise exception 'Tu rol solo puede cambiar el stock de los productos' using errcode = '42501';
    end if;
  elsif tg_table_name = 'orders' then
    if (to_jsonb(new) - array['status', 'stock_state', 'history', 'attachments', 'delivered_at', 'updated_at', 'rev'])
       is distinct from (to_jsonb(old) - array['status', 'stock_state', 'history', 'attachments', 'delivered_at', 'updated_at', 'rev']) then
      raise exception 'Tu rol solo puede cambiar el estado de los pedidos' using errcode = '42501';
    end if;
    if new.status is distinct from old.status and not (
         (r = 'deposito' and new.status in ('en_preparacion', 'listo'))
      or (r = 'chofer' and new.status = 'entregado')
    ) then
      raise exception 'Tu rol no puede pasar pedidos a ese estado' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create trigger limit_role_update before update on public.products
  for each row execute function private.limit_operational_update();
create trigger limit_role_update before update on public.orders
  for each row execute function private.limit_operational_update();

-- -----------------------------------------------------------------------------
-- Siempre al menos un dueño
-- -----------------------------------------------------------------------------

create function private.keep_an_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role <> 'dueno' or (tg_op = 'UPDATE' and new.role = 'dueno') then
    return coalesce(new, old);
  end if;
  -- Se está borrando la distribuidora entera: no aplica.
  if not exists (select 1 from public.companies where id = old.company_id) then return old; end if;
  if not exists (
    select 1 from public.company_members m
     where m.company_id = old.company_id and m.role = 'dueno' and m.user_id <> old.user_id
  ) then
    raise exception 'La distribuidora tiene que tener al menos un dueño';
  end if;
  return coalesce(new, old);
end $$;

create trigger keep_an_owner before update or delete on public.company_members
  for each row execute function private.keep_an_owner();

-- Cualquiera puede dejar un equipo (salvo el último dueño, por el disparador de arriba).
create policy "cada uno puede irse" on public.company_members
  for delete to authenticated using (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Invitaciones: el dueño genera un enlace; quien lo abre con ese email se suma al equipo.
-- No se mandan emails: el dueño comparte el enlace como quiera.
-- -----------------------------------------------------------------------------

create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  email       text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role        text not null check (role in ('dueno', 'administracion', 'deposito', 'chofer')),
  token       text not null unique check (length(token) >= 32),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null
);
create index on public.invitations (company_id);
alter table public.invitations enable row level security;

create policy "el dueño ve las invitaciones" on public.invitations
  for select to authenticated using (private.has_role(company_id, array['dueno']));
create policy "el dueño cancela invitaciones" on public.invitations
  for delete to authenticated using (private.has_role(company_id, array['dueno']));

grant select, delete on public.invitations to authenticated;
revoke all on public.invitations from anon;

create function public.invitar_miembro(p_company uuid, p_email text, p_role text) returns text
language plpgsql security definer set search_path = '' as $$
declare t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not private.has_role(p_company, array['dueno']) then raise exception 'Solo el dueño puede invitar'; end if;
  if p_role not in ('dueno', 'administracion', 'deposito', 'chofer') then raise exception 'Rol inválido'; end if;
  if exists (
    select 1 from public.company_members m join auth.users u on u.id = m.user_id
     where m.company_id = p_company and lower(u.email) = lower(trim(p_email))
  ) then
    raise exception 'Esa persona ya es parte del equipo';
  end if;
  -- Una invitación vigente por email: la nueva reemplaza a la anterior.
  delete from public.invitations
   where company_id = p_company and lower(email) = lower(trim(p_email)) and accepted_at is null;
  insert into public.invitations (company_id, email, role, token, created_by)
  values (p_company, lower(trim(p_email)), p_role, t, (select auth.uid()));
  return t;
end $$;

-- Lo que ve quien abre el enlace antes de ingresar (el enlace es la credencial).
create function public.ver_invitacion(p_token text)
returns table (company_name text, email text, role text, vigente boolean)
language sql stable security definer set search_path = '' as $$
  select co.name, i.email, i.role, (i.accepted_at is null and i.expires_at > now())
    from public.invitations i join public.companies co on co.id = i.company_id
   where i.token = p_token;
$$;

create function public.aceptar_invitacion(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  i public.invitations%rowtype;
  my_email text := lower(coalesce((select auth.jwt()) ->> 'email', ''));
begin
  if (select auth.uid()) is null or private.is_anonymous() then raise exception 'Hay que ingresar con email'; end if;
  select * into i from public.invitations where token = p_token for update;
  if not found then raise exception 'La invitación no existe o fue cancelada'; end if;
  if i.accepted_at is not null then
    if i.accepted_by = (select auth.uid()) then return i.company_id; end if;
    raise exception 'Esta invitación ya se usó';
  end if;
  if i.expires_at < now() then raise exception 'La invitación venció: pedile una nueva al dueño'; end if;
  if my_email <> i.email then
    raise exception 'Esta invitación es para %: ingresá con ese email', i.email;
  end if;
  insert into public.company_members (company_id, user_id, role)
  values (i.company_id, (select auth.uid()), i.role)
  on conflict (company_id, user_id) do nothing;
  update public.invitations set accepted_at = now(), accepted_by = (select auth.uid()) where id = i.id;
  return i.company_id;
end $$;

-- Equipo con emails (auth.users no es visible desde la API).
create function public.equipo(p_company uuid)
returns table (user_id uuid, email text, role text, created_at timestamptz, soy_yo boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_member(p_company) then raise exception 'Sin acceso a esta distribuidora'; end if;
  return query
    select m.user_id, u.email::text, m.role, m.created_at, m.user_id = (select auth.uid())
      from public.company_members m join auth.users u on u.id = m.user_id
     where m.company_id = p_company
     order by case m.role when 'dueno' then 0 when 'administracion' then 1 when 'deposito' then 2 else 3 end, u.email;
end $$;

-- -----------------------------------------------------------------------------
-- Permisos de ejecución
-- -----------------------------------------------------------------------------

revoke execute on function private.limit_operational_update(), private.keep_an_owner() from public, anon, authenticated;

revoke execute on function
  public.invitar_miembro(uuid, text, text),
  public.ver_invitacion(text),
  public.aceptar_invitacion(text),
  public.equipo(uuid)
from public, anon;

grant execute on function
  public.invitar_miembro(uuid, text, text),
  public.aceptar_invitacion(text),
  public.equipo(uuid)
to authenticated;

-- Quien recibe el enlace todavía no tiene cuenta: puede ver a qué lo invitan.
grant execute on function public.ver_invitacion(text) to anon, authenticated;

commit;
