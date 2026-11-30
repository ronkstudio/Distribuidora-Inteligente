-- =============================================================================
-- Guardado atómico y sin pisarse.
--
-- 1. Cada fila editable lleva una versión (rev) que sube en cada cambio.
-- 2. El panel guarda con guardar_cambios(): todos los cambios de una acción en una sola
--    transacción (se guarda todo o nada). Cada modificación dice qué versión tenía a la
--    vista; si otra persona la cambió mientras tanto, se rechaza todo y se avisa, en vez
--    de pisar el cambio ajeno.
-- 3. companies.data_version sube con cada guardado: el resto del equipo se entera de que
--    hay datos nuevos consultando un solo número.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Versiones
-- -----------------------------------------------------------------------------

alter table public.categories  add column rev integer not null default 0;
alter table public.price_lists add column rev integer not null default 0;
alter table public.products    add column rev integer not null default 0;
alter table public.clients     add column rev integer not null default 0;
alter table public.orders      add column rev integer not null default 0;
alter table public.payments    add column rev integer not null default 0;
alter table public.companies   add column rev integer not null default 0;
alter table public.companies   add column data_version bigint not null default 0;

-- La versión la pone la base, nunca el navegador.
create function private.bump_rev() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.rev := old.rev + 1;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['categories', 'price_lists', 'products', 'clients', 'orders', 'payments'] loop
    execute format('create trigger bump_rev before update on public.%I for each row execute function private.bump_rev()', t);
  end loop;
end $$;

-- En la distribuidora, la versión cuenta solo cambios de configuración (no el número de pedido).
create function private.bump_company_rev() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.settings is distinct from old.settings or new.name is distinct from old.name then
    new.rev := old.rev + 1;
  else
    new.rev := old.rev;
  end if;
  new.data_version := greatest(old.data_version, new.data_version);
  return new;
end $$;

create trigger bump_rev before update on public.companies
  for each row execute function private.bump_company_rev();

-- -----------------------------------------------------------------------------
-- Aviso de cambios al resto del equipo
-- -----------------------------------------------------------------------------

create function private.touch_company(cid uuid) returns bigint
language sql security definer set search_path = '' as $$
  update public.companies set data_version = data_version + 1 where id = cid returning data_version;
$$;

-- Pedidos que entran o se cancelan desde el portal (funciones del servidor, no el panel).
create function private.touch_from_portal() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then
    perform private.touch_company(new.company_id);
  end if;
  return null;
end $$;

create trigger touch_from_portal after insert or update on public.orders
  for each row execute function private.touch_from_portal();

-- -----------------------------------------------------------------------------
-- Qué puede guardar cada rol (lo mismo que las reglas de las tablas, para dar un
-- mensaje claro en vez de un rechazo genérico).
-- -----------------------------------------------------------------------------

create function private.can_write(cid uuid, t text, kind text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare r text := private.my_role(cid);
begin
  if r is null then return false; end if;
  if r in ('dueno', 'administracion') then return true; end if;
  if t in ('products', 'orders') and kind = 'update' then return true; end if;
  if t in ('inventory_movements', 'audit_log') and kind = 'insert' then return true; end if;
  if t = 'payments' and kind = 'insert' and r = 'chofer' then return true; end if;
  return false;
end $$;

-- -----------------------------------------------------------------------------
-- guardar_cambios
--
-- p_ops: lista ordenada de operaciones [{ "t": tabla, "op": "insert"|"update"|"delete", "rows": [...] }]
--   insert  filas completas (sin rev)
--   update  filas completas con la rev que se tenía a la vista (tablas con versión)
--   delete  claves: { id, rev } (con versión), { id } o { price_list_id, product_id }
--   companies/update: [{ "settings", "name", "rev" }]
-- p_known_version: la data_version que tenía el panel (para saber si alguien más guardó).
-- Devuelve { revs: { tabla: { id: rev } }, numbers: { id_pedido: número },
--            next_order_number, data_version, others_changed }
-- Se ejecuta con los permisos de quien llama: valen todas las reglas de las tablas.
-- -----------------------------------------------------------------------------

create function public.guardar_cambios(p_company uuid, p_ops jsonb, p_known_version bigint default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  op       jsonb;
  t        text;
  kind     text;
  rws      jsonb;
  n        integer;
  cnt      integer;
  cols     text;
  setcols  text;
  srccols  text;
  excl     text;
  keycols  text;
  versioned boolean;
  touched  jsonb := '{}'::jsonb;
  new_orders text[] := '{}';
  ids      text[];
  revs     jsonb := '{}'::jsonb;
  m        jsonb;
  dv_before bigint;
  dv_after  bigint;
  co       record;
begin
  if not private.is_member(p_company) then
    raise exception 'Sin acceso a esta distribuidora' using errcode = '42501';
  end if;
  if jsonb_typeof(p_ops) <> 'array' then raise exception 'Formato inválido'; end if;

  select data_version into dv_before from public.companies where id = p_company;

  for op in select value from jsonb_array_elements(p_ops) loop
    t := op ->> 't';
    kind := op ->> 'op';
    if kind not in ('insert', 'update', 'delete') then raise exception 'Operación inválida: %', kind; end if;
    -- company_id siempre es el de la distribuidora, diga lo que diga el navegador.
    select coalesce(jsonb_agg(r || jsonb_build_object('company_id', p_company)), '[]'::jsonb)
      into rws from jsonb_array_elements(op -> 'rows') r;
    n := jsonb_array_length(rws);
    continue when n = 0;

    -- Configuración de la distribuidora.
    if t = 'companies' then
      if kind <> 'update' or n <> 1 then raise exception 'Operación inválida'; end if;
      if not private.is_admin(p_company) then
        raise exception 'Tu rol no permite cambiar la configuración' using errcode = '42501';
      end if;
      update public.companies
         set settings = rws -> 0 -> 'settings',
             name = coalesce(nullif(trim(rws -> 0 ->> 'name'), ''), name)
       where id = p_company and rev = (rws -> 0 ->> 'rev')::integer;
      if not found then
        raise exception 'conflicto:companies' using errcode = 'DI409',
          hint = 'Otra persona cambió la configuración mientras la editabas';
      end if;
      touched := jsonb_set(touched, '{companies}', '[]'::jsonb);
      continue;
    end if;

    if t not in ('categories', 'price_lists', 'products', 'price_list_prices', 'clients', 'orders',
                 'order_items', 'payments', 'inventory_movements', 'price_changes', 'audit_log') then
      raise exception 'Tabla no permitida: %', t;
    end if;
    if not private.can_write(p_company, t, kind) then
      raise exception 'Tu rol no permite este cambio (%)', t using errcode = '42501';
    end if;
    versioned := t in ('categories', 'price_lists', 'products', 'clients', 'orders', 'payments');
    keycols := case when t = 'price_list_prices' then 'company_id, price_list_id, product_id' else 'company_id, id' end;

    -- Columnas que trae el navegador y existen en la tabla (rev la maneja la base).
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
           string_agg(quote_ident(a.attname), ', ' order by a.attnum)
             filter (where a.attname not in ('company_id', 'id', 'price_list_id', 'product_id')),
           string_agg('s.' || quote_ident(a.attname), ', ' order by a.attnum)
             filter (where a.attname not in ('company_id', 'id', 'price_list_id', 'product_id')),
           string_agg('excluded.' || quote_ident(a.attname), ', ' order by a.attnum)
             filter (where a.attname not in ('company_id', 'id', 'price_list_id', 'product_id'))
      into cols, setcols, srccols, excl
      from pg_attribute a
     where a.attrelid = format('public.%I', t)::regclass and a.attnum > 0 and not a.attisdropped
       and a.attname <> 'rev' and (rws -> 0) ? a.attname;

    if kind = 'insert' then
      if t in ('inventory_movements', 'price_changes', 'audit_log') then
        -- Historiales: solo se agregan; repetir un envío no duplica.
        execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1) on conflict do nothing',
                       t, cols, cols, t) using rws;
      elsif not versioned then
        execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1) on conflict (%s) do update set (%s) = row(%s)',
                       t, cols, cols, t, keycols, setcols, excl) using rws;
      else
        execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1)',
                       t, cols, cols, t) using rws;
        if t = 'orders' then
          select new_orders || array_agg(r ->> 'id') into new_orders from jsonb_array_elements(rws) r;
        end if;
      end if;

    elsif kind = 'update' then
      if not versioned then
        -- Sin versión propia (ítems de pedido, precios por lista): van junto con su pedido o lista.
        execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1) on conflict (%s) do update set (%s) = row(%s)',
                       t, cols, cols, t, keycols, setcols, excl) using rws;
      else
        if exists (select 1 from jsonb_array_elements(rws) r where not (r ? 'rev')) then
          raise exception 'Falta la versión de una fila de %', t;
        end if;
        execute format(
          'update public.%1$I d set (%2$s) = row(%3$s) from jsonb_populate_recordset(null::public.%1$I, $1) s
            where d.company_id = $2 and d.id = s.id and d.rev = s.rev',
          t, setcols, srccols) using rws, p_company;
        get diagnostics cnt = row_count;
        if cnt < n then
          raise exception 'conflicto:%', t using errcode = 'DI409',
            hint = 'Otra persona cambió estos datos mientras los editabas';
        end if;
      end if;

    else -- delete
      if t = 'price_list_prices' then
        execute 'delete from public.price_list_prices d using jsonb_array_elements($1) r
                  where d.company_id = $2 and d.price_list_id = r ->> ''price_list_id'' and d.product_id = r ->> ''product_id'''
          using rws, p_company;
      elsif versioned then
        execute format('delete from public.%I d using jsonb_array_elements($1) r
                         where d.company_id = $2 and d.id = r ->> ''id'' and d.rev = (r ->> ''rev'')::integer', t)
          using rws, p_company;
        -- Si alguna sigue existiendo es porque otra persona la cambió (si ya no existe, da igual).
        execute format('select count(*) from public.%I d join jsonb_array_elements($1) r on d.id = r ->> ''id'' where d.company_id = $2', t)
          into cnt using rws, p_company;
        if cnt > 0 then
          raise exception 'conflicto:%', t using errcode = 'DI409',
            hint = 'Otra persona cambió estos datos mientras los editabas';
        end if;
      else
        execute format('delete from public.%I d using jsonb_array_elements($1) r where d.company_id = $2 and d.id = r ->> ''id''', t)
          using rws, p_company;
      end if;
    end if;

    if versioned and kind <> 'delete' then
      select coalesce(touched -> t, '[]'::jsonb) || coalesce(jsonb_agg(r ->> 'id'), '[]'::jsonb)
        into m from jsonb_array_elements(rws) r;
      touched := jsonb_set(touched, array[t], m);
    end if;
  end loop;

  -- Versiones nuevas de lo guardado.
  for t in select jsonb_object_keys(touched) loop
    if t = 'companies' then
      select jsonb_build_object(p_company::text, c.rev) into m from public.companies c where c.id = p_company;
    else
      select array_agg(x) into ids from jsonb_array_elements_text(touched -> t) x;
      execute format('select coalesce(jsonb_object_agg(id, rev), ''{}''::jsonb) from public.%I where company_id = $1 and id = any($2)', t)
        into m using p_company, ids;
    end if;
    revs := revs || jsonb_build_object(t, m);
  end loop;

  dv_after := private.touch_company(p_company);
  select next_order_number into co from public.companies where id = p_company;

  return jsonb_build_object(
    'revs', revs,
    'numbers', coalesce((select jsonb_object_agg(o.id, o.number) from public.orders o
                          where o.company_id = p_company and o.id = any(new_orders)), '{}'::jsonb),
    'next_order_number', co.next_order_number,
    'data_version', dv_after,
    -- Hubo guardados de otras personas (o pedidos del portal) desde la versión que tenía el panel.
    'others_changed', p_known_version is not null and dv_before <> p_known_version
  );
end $$;

-- -----------------------------------------------------------------------------
-- Cortar el acceso de un comercio: enlace nuevo y fuera los dispositivos, junto.
-- -----------------------------------------------------------------------------

create function public.cortar_acceso_portal(p_company uuid, p_client text, p_token text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_admin(p_company) then raise exception 'Tu rol no permite este cambio' using errcode = '42501'; end if;
  update public.clients set portal_token = p_token where company_id = p_company and id = p_client;
  if not found then raise exception 'Cliente inexistente'; end if;
  delete from public.client_members where company_id = p_company and client_id = p_client;
  perform private.touch_company(p_company);
end $$;

-- -----------------------------------------------------------------------------
-- Permisos
-- -----------------------------------------------------------------------------

revoke execute on function private.bump_rev(), private.bump_company_rev(), private.touch_from_portal(),
  private.touch_company(uuid), private.can_write(uuid, text, text) from public, anon, authenticated;
grant execute on function private.touch_company(uuid), private.can_write(uuid, text, text) to authenticated;

revoke execute on function public.guardar_cambios(uuid, jsonb, bigint), public.cortar_acceso_portal(uuid, text, text) from public, anon;
grant execute on function public.guardar_cambios(uuid, jsonb, bigint), public.cortar_acceso_portal(uuid, text, text) to authenticated;

commit;
