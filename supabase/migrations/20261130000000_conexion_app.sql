-- =============================================================================
-- Conexión de la app: enlace propio por comercio, numeración única de pedidos
-- y una sola consulta para el portal.
-- =============================================================================

-- Las zonas de reparto viven en companies.settings (igual que en la app).
drop table public.delivery_zones;

-- El pedido guarda la lista usada como referencia histórica: no debe impedir borrar listas.
alter table public.orders drop constraint orders_company_id_price_list_id_fkey;

-- Los historiales de stock y de precios se conservan aunque se borre el producto (como en la app).
alter table public.inventory_movements drop constraint inventory_movements_company_id_product_id_fkey;
alter table public.price_changes drop constraint price_changes_company_id_product_id_fkey;

-- -----------------------------------------------------------------------------
-- Sesiones anónimas (comercios que entran por enlace): no pueden crear distribuidoras.
-- -----------------------------------------------------------------------------

create function private.is_anonymous() returns boolean
language sql stable as $$
  select coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false);
$$;
grant execute on function private.is_anonymous() to authenticated;

create or replace function public.crear_distribuidora(p_name text, p_slug text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  if (select auth.uid()) is null or private.is_anonymous() then
    raise exception 'Hay que iniciar sesión con email';
  end if;
  insert into public.companies (name, slug) values (trim(p_name), lower(trim(p_slug))) returning id into cid;
  insert into public.company_members (company_id, user_id, role) values (cid, (select auth.uid()), 'dueno');
  return cid;
end $$;

-- Las sesiones anónimas tampoco pueden ser parte de un equipo.
create function private.user_is_anonymous(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select u.is_anonymous from auth.users u where u.id = uid), false);
$$;
grant execute on function private.user_is_anonymous(uuid) to authenticated;

create policy "el equipo no admite sesiones anónimas" on public.company_members
  as restrictive for insert to authenticated
  with check (not private.user_is_anonymous(user_id));

-- -----------------------------------------------------------------------------
-- Numeración de pedidos: la asigna la base, sin repetidos ni huecos aunque el
-- panel y el portal carguen a la vez. El panel propone su número; si ya se usó,
-- recibe el siguiente libre.
-- -----------------------------------------------------------------------------

drop function public.siguiente_numero_pedido(uuid);

create function private.keep_next_number() returns trigger
language plpgsql as $$
begin
  new.next_order_number := greatest(old.next_order_number, new.next_order_number);
  return new;
end $$;

create trigger companies_next_number before update on public.companies
  for each row execute function private.keep_next_number();

create function private.assign_order_number() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  -- Un upsert de un pedido que ya existe también pasa por acá: no se renumera.
  if exists (select 1 from public.orders o where o.company_id = new.company_id and o.id = new.id) then
    return new;
  end if;
  update public.companies
     set next_order_number = greatest(next_order_number, coalesce(new.number, 0)) + 1
   where id = new.company_id
   returning next_order_number - 1 into n;
  new.number := n;
  return new;
end $$;

create trigger orders_number before insert on public.orders
  for each row execute function private.assign_order_number();

-- -----------------------------------------------------------------------------
-- Enlace propio de cada comercio
-- -----------------------------------------------------------------------------

alter table public.clients add column portal_token text unique
  check (portal_token is null or length(portal_token) >= 32);

-- El comercio abre su enlace: queda habilitado para comprar con esa sesión.
create function public.portal_unirse(p_token text)
returns table (company_id uuid, client_id text, client_name text, company_name text)
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  if (select auth.uid()) is null then raise exception 'Hay que iniciar sesión'; end if;
  select cl.company_id, cl.id, cl.name, co.name as company_name into c
    from public.clients cl join public.companies co on co.id = cl.company_id
   where cl.portal_token = p_token and cl.active;
  if not found then
    raise exception 'Este enlace ya no es válido. Pedile uno nuevo a tu distribuidora.';
  end if;
  insert into public.client_members (company_id, client_id, user_id)
  values (c.company_id, c.id, (select auth.uid())) on conflict do nothing;
  return query select c.company_id, c.id, c.name, c.company_name;
end $$;

-- -----------------------------------------------------------------------------
-- Todo lo que ve el comercio, en una consulta y con la forma que usa la app.
-- Sin costos, sin stock exacto (solo disponibilidad), sin otros clientes,
-- sin notas internas ni límites de crédito.
-- -----------------------------------------------------------------------------

create function public.portal_tienda(p_company uuid, p_client text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cl public.clients%rowtype;
  co public.companies%rowtype;
begin
  if not private.is_client_member(p_company, p_client) then raise exception 'Sin acceso a este comercio'; end if;
  select * into cl from public.clients where company_id = p_company and id = p_client;
  select * into co from public.companies where id = p_company;

  return jsonb_build_object(
    'settings', jsonb_build_object(
      'businessName', coalesce(co.settings ->> 'businessName', co.name),
      'logo', co.settings -> 'logo',
      'phone', coalesce(co.settings ->> 'phone', ''),
      'whatsapp', coalesce(co.settings ->> 'whatsapp', ''),
      'email', coalesce(co.settings ->> 'email', ''),
      'delivery', coalesce(co.settings -> 'delivery', '{"zones": [], "cutoffHour": 18}'::jsonb),
      'portalInitialStatus', coalesce(co.settings #>> '{orders,portalInitialStatus}', 'recibido')
    ),
    'client', jsonb_build_object(
      'id', cl.id, 'name', cl.name, 'contactName', cl.contact_name, 'phone', cl.phone,
      'address', cl.address, 'city', cl.city, 'createdAt', cl.created_at
    ),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name)
        from public.categories c where c.company_id = p_company
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'sku', p.sku, 'name', p.name, 'brand', p.brand, 'categoryId', p.category_id,
        'description', p.description, 'size', p.size, 'baseUnit', p.base_unit,
        'presentations', p.presentations, 'keywords', to_jsonb(p.keywords), 'image', p.image_url,
        -- Precio por unidad base según la lista del cliente.
        'price', private.unit_price(p_company, cl.price_list_id, p.id),
        'availability', case when p.stock - p.reserved <= 0 then 'sin_stock'
                             when p.stock - p.reserved <= p.min_stock then 'ultimas'
                             else 'disponible' end
      ) order by p.name)
        from public.products p where p.company_id = p_company and p.active
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.number, 'clientId', o.client_id, 'createdAt', o.created_at,
        'updatedAt', o.updated_at, 'channel', o.channel, 'status', o.status,
        'discountPct', o.discount_pct, 'deliveryAddress', o.delivery_address,
        'deliveryDate', o.delivery_date, 'deliveredAt', o.delivered_at,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id, 'productId', i.product_id, 'presentationId', i.presentation_id,
            'quantity', i.quantity, 'unitPrice', i.unit_price, 'listPrice', i.list_price,
            'productName', i.product_name, 'presentationName', i.presentation_name,
            'factor', i.factor, 'sku', i.sku) order by i.position)
            from public.order_items i where i.company_id = o.company_id and i.order_id = o.id
        ), '[]'::jsonb)
      ) order by o.created_at desc, o.number desc)
        from public.orders o where o.company_id = p_company and o.client_id = p_client
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pa.id, 'at', pa.at, 'clientId', pa.client_id, 'amount', pa.amount,
        'method', pa.method, 'orderId', pa.order_id) order by pa.at desc)
        from public.payments pa where pa.company_id = p_company and pa.client_id = p_client
    ), '[]'::jsonb)
  );
end $$;

-- -----------------------------------------------------------------------------
-- Pedido desde el portal: ahora con dirección y fecha de entrega, y el número
-- lo asigna el disparador de pedidos.
-- -----------------------------------------------------------------------------

drop function public.portal_crear_pedido(uuid, text, jsonb, text);

create function public.portal_crear_pedido(
  p_company uuid, p_client text, p_items jsonb,
  p_notes text default '', p_address text default null, p_delivery_date date default null
)
returns table (order_id text, number integer)
language plpgsql security definer set search_path = '' as $$
declare
  cl public.clients%rowtype;
  n integer;
  oid text := 'ord_' || replace(gen_random_uuid()::text, '-', '');
  st text;
  it jsonb;
  prod public.products%rowtype;
  pres jsonb;
  qty numeric;
  unit numeric;
  pos integer := 0;
begin
  if not private.is_client_member(p_company, p_client) then raise exception 'Sin acceso a este comercio'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'El pedido está vacío'; end if;
  if jsonb_array_length(p_items) > 300 then raise exception 'Demasiados ítems'; end if;
  if p_delivery_date is not null and p_delivery_date < current_date - 1 then raise exception 'La fecha de entrega ya pasó'; end if;

  select * into cl from public.clients c where c.company_id = p_company and c.id = p_client;
  select coalesce(settings #>> '{orders,portalInitialStatus}', 'recibido') into st from public.companies where id = p_company;
  if st not in ('recibido', 'pendiente_revision') then st := 'recibido'; end if;

  insert into public.orders (id, company_id, number, client_id, channel, status, notes, delivery_address,
                             delivery_date, price_list_id, history)
  values (oid, p_company, 0, p_client, 'portal', st, left(coalesce(p_notes, ''), 1000),
          left(coalesce(nullif(trim(p_address), ''), trim(cl.address || ', ' || cl.city)), 300),
          p_delivery_date, cl.price_list_id,
          jsonb_build_array(jsonb_build_object(
            'id', 'ev_' || replace(gen_random_uuid()::text, '-', ''), 'at', now(), 'type', 'creado',
            'description', 'Pedido creado desde el portal', 'actor', 'Portal: ' || cl.name)))
  returning orders.number into n;

  for it in select * from jsonb_array_elements(p_items) loop
    qty := (it ->> 'quantity')::numeric;
    if qty is null or qty <= 0 or qty > 100000 then raise exception 'Cantidad inválida'; end if;

    select * into prod from public.products p
     where p.company_id = p_company and p.id = it ->> 'product_id' and p.active;
    if not found then raise exception 'Un producto del carrito ya no está disponible'; end if;

    select x into pres from jsonb_array_elements(prod.presentations) x where x ->> 'id' = it ->> 'presentation_id';
    if pres is null then raise exception 'Presentación inválida'; end if;

    unit := round(private.unit_price(p_company, cl.price_list_id, prod.id)
                  * (pres ->> 'factor')::numeric
                  * (1 - coalesce((pres ->> 'discountPct')::numeric, 0) / 100), 2);

    insert into public.order_items (id, company_id, order_id, position, product_id, presentation_id, quantity,
                                    unit_price, list_price, unit_cost, product_name, presentation_name, factor, sku)
    values ('it_' || replace(gen_random_uuid()::text, '-', ''), p_company, oid, pos, prod.id, pres ->> 'id', qty,
            unit, unit, round(prod.cost * (pres ->> 'factor')::numeric, 2),
            prod.name, pres ->> 'name', (pres ->> 'factor')::numeric, prod.sku);
    pos := pos + 1;
  end loop;

  insert into public.audit_log (id, company_id, entity, action, description, ref_id)
  values ('aud_' || replace(gen_random_uuid()::text, '-', ''), p_company, 'pedido', 'alta',
          'Pedido P-' || lpad(n::text, 5, '0') || ' recibido desde el portal (' || cl.name || ')', oid);

  return query select oid, n;
end $$;

-- -----------------------------------------------------------------------------
-- Permisos
-- -----------------------------------------------------------------------------

revoke execute on function private.keep_next_number(), private.assign_order_number() from public, anon, authenticated;

revoke execute on function
  public.portal_unirse(text),
  public.portal_tienda(uuid, text),
  public.portal_crear_pedido(uuid, text, jsonb, text, text, date)
from public, anon;

grant execute on function
  public.portal_unirse(text),
  public.portal_tienda(uuid, text),
  public.portal_crear_pedido(uuid, text, jsonb, text, text, date)
to authenticated;
