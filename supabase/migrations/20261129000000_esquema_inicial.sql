-- =============================================================================
-- Distribuidora Inteligente — esquema inicial (Supabase / Postgres)
--
-- Varias distribuidoras en la misma base. Reglas de aislamiento:
--   1. Toda tabla de datos tiene company_id y seguridad por fila (RLS): un
--      usuario solo ve y modifica filas de las distribuidoras de las que es miembro.
--   2. Las referencias entre tablas son compuestas (company_id, id): es imposible
--      enlazar un pedido de una distribuidora con un cliente o producto de otra.
--   3. Los comercios (compradores) NO leen tablas: usan funciones portal_* que
--      verifican su acceso y devuelven solo lo que pueden ver (sin costos, sin
--      stock exacto, sin otros clientes). Los precios del pedido se calculan en
--      el servidor, no se confía en lo que manda el navegador.
-- =============================================================================

-- gen_random_uuid() viene incluido en Postgres 13+.

-- Funciones internas: en un esquema que la API no expone.
create schema if not exists private;

-- -----------------------------------------------------------------------------
-- Distribuidoras y usuarios
-- -----------------------------------------------------------------------------

create table public.companies (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(trim(name)) > 0),
  slug              text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  settings          jsonb not null default '{}'::jsonb,
  next_order_number integer not null default 1001,
  created_at        timestamptz not null default now()
);

create table public.company_members (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'administracion'
             check (role in ('dueno', 'administracion', 'deposito', 'chofer')),
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
create index on public.company_members (user_id);

-- -----------------------------------------------------------------------------
-- Funciones de permiso (security definer para no depender de RLS recursiva)
-- -----------------------------------------------------------------------------

create function private.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
    where m.company_id = cid and m.user_id = (select auth.uid())
  );
$$;

create function private.has_role(cid uuid, roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
    where m.company_id = cid and m.user_id = (select auth.uid()) and m.role = any (roles)
  );
$$;

-- -----------------------------------------------------------------------------
-- Catálogo
-- -----------------------------------------------------------------------------

create table public.categories (
  id         text not null default gen_random_uuid()::text,
  company_id uuid not null references public.companies(id) on delete cascade,
  name       text not null,
  primary key (company_id, id)
);

create table public.products (
  id            text not null default gen_random_uuid()::text,
  company_id    uuid not null references public.companies(id) on delete cascade,
  sku           text not null,
  name          text not null,
  brand         text not null default '',
  category_id   text not null,
  description   text not null default '',
  size          text not null default '',
  base_unit     text not null default 'unidad',
  -- [{ "id", "name", "factor", "discountPct" }]
  presentations jsonb not null default '[]'::jsonb check (jsonb_typeof(presentations) = 'array'),
  price         numeric(14,2) not null default 0 check (price >= 0),
  cost          numeric(14,2) not null default 0 check (cost >= 0),
  stock         numeric(14,3) not null default 0,
  reserved      numeric(14,3) not null default 0,
  min_stock     numeric(14,3) not null default 0,
  active        boolean not null default true,
  image_url     text,
  keywords      text[] not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (company_id, id),
  unique (company_id, sku),
  foreign key (company_id, category_id) references public.categories(company_id, id)
);

create table public.price_lists (
  id             text not null default gen_random_uuid()::text,
  company_id     uuid not null references public.companies(id) on delete cascade,
  name           text not null,
  kind           text not null default 'mayorista'
                 check (kind in ('mayorista', 'minorista', 'distribuidor', 'especial', 'personalizada')),
  description    text not null default '',
  adjustment_pct numeric(7,2) not null default 0,
  created_at     timestamptz not null default now(),
  primary key (company_id, id)
);

-- Precio propio de un producto en una lista (si no hay, se usa el ajuste de la lista).
create table public.price_list_prices (
  company_id    uuid not null,
  price_list_id text not null,
  product_id    text not null,
  price         numeric(14,2) not null check (price >= 0),
  primary key (company_id, price_list_id, product_id),
  foreign key (company_id, price_list_id) references public.price_lists(company_id, id) on delete cascade,
  foreign key (company_id, product_id) references public.products(company_id, id) on delete cascade
);

create table public.price_changes (
  id            text not null default gen_random_uuid()::text,
  company_id    uuid not null references public.companies(id) on delete cascade,
  at            timestamptz not null default now(),
  product_id    text not null,
  price_list_id text,
  old_price     numeric(14,2),
  new_price     numeric(14,2),
  note          text,
  primary key (company_id, id),
  foreign key (company_id, product_id) references public.products(company_id, id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- Clientes (comercios) y su acceso al portal
-- -----------------------------------------------------------------------------

create table public.clients (
  id            text not null default gen_random_uuid()::text,
  company_id    uuid not null references public.companies(id) on delete cascade,
  name          text not null,
  legal_name    text,
  cuit          text,
  contact_name  text not null default '',
  phone         text not null default '',
  email         text,
  address       text not null default '',
  city          text not null default '',
  price_list_id text not null,
  active        boolean not null default true,
  notes         text,
  credit_limit  numeric(14,2),
  created_at    timestamptz not null default now(),
  primary key (company_id, id),
  foreign key (company_id, price_list_id) references public.price_lists(company_id, id)
);

-- Usuarios del comercio que pueden comprar en el portal de esa distribuidora.
-- Un mismo usuario puede comprarle a varias distribuidoras (una fila por cada una).
create table public.client_members (
  company_id uuid not null,
  client_id  text not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (company_id, client_id, user_id),
  foreign key (company_id, client_id) references public.clients(company_id, id) on delete cascade
);
create index on public.client_members (user_id);

-- -----------------------------------------------------------------------------
-- Pedidos
-- -----------------------------------------------------------------------------

create table public.orders (
  id               text not null default gen_random_uuid()::text,
  company_id       uuid not null references public.companies(id) on delete cascade,
  number           integer not null,
  client_id        text not null,
  channel          text not null
                   check (channel in ('portal', 'whatsapp', 'telefono', 'email', 'presencial', 'texto', 'foto')),
  status           text not null
                   check (status in ('recibido', 'pendiente_revision', 'confirmado', 'en_preparacion', 'listo', 'entregado', 'cancelado')),
  discount_pct     numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  notes            text not null default '',
  source_text      text,
  delivery_address text,
  delivery_date    date,
  stock_state      text not null default 'none' check (stock_state in ('none', 'reserved', 'deducted')),
  price_list_id    text not null,
  -- Adjuntos: rutas en Supabase Storage [{ "id", "name", "type", "size", "path", "addedAt" }]
  attachments      jsonb not null default '[]'::jsonb,
  -- Historial: [{ "id", "at", "type", "description", "actor" }]
  history          jsonb not null default '[]'::jsonb,
  delivered_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (company_id, id),
  unique (company_id, number),
  foreign key (company_id, client_id) references public.clients(company_id, id),
  foreign key (company_id, price_list_id) references public.price_lists(company_id, id)
);
create index on public.orders (company_id, client_id);
create index on public.orders (company_id, status);

create table public.order_items (
  id                text not null default gen_random_uuid()::text,
  company_id        uuid not null,
  order_id          text not null,
  position          integer not null default 0,
  product_id        text not null,
  presentation_id   text not null,
  quantity          numeric(14,3) not null check (quantity > 0),
  unit_price        numeric(14,2) not null check (unit_price >= 0),
  list_price        numeric(14,2) not null check (list_price >= 0),
  unit_cost         numeric(14,2),
  -- Instantáneas: el histórico no depende del catálogo actual.
  product_name      text not null,
  presentation_name text not null,
  factor            numeric(14,3) not null check (factor > 0),
  sku               text not null,
  primary key (company_id, id),
  foreign key (company_id, order_id) references public.orders(company_id, id) on delete cascade,
  foreign key (company_id, product_id) references public.products(company_id, id)
);
create index on public.order_items (company_id, order_id);

-- -----------------------------------------------------------------------------
-- Cobranza, inventario, reparto, auditoría
-- -----------------------------------------------------------------------------

create table public.payments (
  id         text not null default gen_random_uuid()::text,
  company_id uuid not null references public.companies(id) on delete cascade,
  at         timestamptz not null default now(),
  client_id  text not null,
  amount     numeric(14,2) not null check (amount > 0),
  method     text not null check (method in ('efectivo', 'transferencia', 'cheque', 'otro')),
  note       text,
  order_id   text,
  primary key (company_id, id),
  foreign key (company_id, client_id) references public.clients(company_id, id),
  foreign key (company_id, order_id) references public.orders(company_id, id) on delete set null (order_id)
);
create index on public.payments (company_id, client_id);

create table public.inventory_movements (
  id             text not null default gen_random_uuid()::text,
  company_id     uuid not null references public.companies(id) on delete cascade,
  at             timestamptz not null default now(),
  product_id     text not null,
  type           text not null check (type in ('ingreso', 'egreso', 'ajuste', 'reserva', 'liberacion', 'entrega')),
  quantity       numeric(14,3) not null,
  stock_after    numeric(14,3) not null,
  reserved_after numeric(14,3) not null,
  order_id       text,
  note           text,
  primary key (company_id, id),
  foreign key (company_id, product_id) references public.products(company_id, id) on delete cascade
);
create index on public.inventory_movements (company_id, product_id);

create table public.delivery_zones (
  id         text not null default gen_random_uuid()::text,
  company_id uuid not null references public.companies(id) on delete cascade,
  name       text not null,
  cities     text[] not null default '{}',
  days       smallint[] not null default '{}',
  primary key (company_id, id)
);

create table public.audit_log (
  id          text not null default gen_random_uuid()::text,
  company_id  uuid not null references public.companies(id) on delete cascade,
  at          timestamptz not null default now(),
  user_id     uuid default auth.uid(),
  entity      text not null,
  action      text not null,
  description text not null,
  ref_id      text,
  primary key (company_id, id)
);
create index on public.audit_log (company_id, at desc);

-- -----------------------------------------------------------------------------
-- Seguridad por fila
-- -----------------------------------------------------------------------------

alter table public.companies           enable row level security;
alter table public.company_members     enable row level security;
alter table public.categories          enable row level security;
alter table public.products            enable row level security;
alter table public.price_lists         enable row level security;
alter table public.price_list_prices   enable row level security;
alter table public.price_changes       enable row level security;
alter table public.clients             enable row level security;
alter table public.client_members      enable row level security;
alter table public.orders              enable row level security;
alter table public.order_items         enable row level security;
alter table public.payments            enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.delivery_zones      enable row level security;
alter table public.audit_log           enable row level security;

-- Distribuidora: la ven sus miembros; la modifica el dueño. Se crea con crear_distribuidora().
create policy "miembros ven su distribuidora" on public.companies
  for select to authenticated using (private.is_member(id));
create policy "el dueño modifica su distribuidora" on public.companies
  for update to authenticated using (private.has_role(id, array['dueno'])) with check (private.has_role(id, array['dueno']));

-- Equipo: lo ven los miembros; lo administra el dueño.
create policy "miembros ven al equipo" on public.company_members
  for select to authenticated using (private.is_member(company_id));
create policy "el dueño agrega miembros" on public.company_members
  for insert to authenticated with check (private.has_role(company_id, array['dueno']));
create policy "el dueño cambia roles" on public.company_members
  for update to authenticated using (private.has_role(company_id, array['dueno'])) with check (private.has_role(company_id, array['dueno']));
create policy "el dueño quita miembros" on public.company_members
  for delete to authenticated using (private.has_role(company_id, array['dueno']) and user_id <> (select auth.uid()));

-- Datos operativos: todo el equipo de la distribuidora, y nadie más.
do $$
declare t text;
begin
  foreach t in array array[
    'categories', 'products', 'price_lists', 'price_list_prices', 'price_changes',
    'clients', 'client_members', 'orders', 'order_items', 'payments',
    'inventory_movements', 'delivery_zones'
  ] loop
    execute format(
      'create policy "solo el equipo de la distribuidora" on public.%I for all to authenticated
         using (private.is_member(company_id)) with check (private.is_member(company_id))', t);
  end loop;
end $$;

-- Auditoría: se lee y se agrega, no se edita ni se borra.
create policy "el equipo lee la auditoría" on public.audit_log
  for select to authenticated using (private.is_member(company_id));
create policy "el equipo registra auditoría" on public.audit_log
  for insert to authenticated with check (private.is_member(company_id));

-- Permisos de la API: los usuarios con sesión pueden operar (siempre filtrados por las
-- políticas de arriba); los anónimos no tienen acceso a ninguna tabla.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- -----------------------------------------------------------------------------
-- Funciones del panel
-- -----------------------------------------------------------------------------

-- Crea una distribuidora y deja al usuario actual como dueño.
create function public.crear_distribuidora(p_name text, p_slug text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  if (select auth.uid()) is null then raise exception 'Hay que iniciar sesión'; end if;
  insert into public.companies (name, slug) values (trim(p_name), lower(trim(p_slug))) returning id into cid;
  insert into public.company_members (company_id, user_id, role) values (cid, (select auth.uid()), 'dueno');
  return cid;
end $$;

-- Próximo número de pedido de la distribuidora, sin repetidos aunque dos personas carguen a la vez.
create function public.siguiente_numero_pedido(p_company uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not private.is_member(p_company) then raise exception 'Sin acceso a esta distribuidora'; end if;
  update public.companies set next_order_number = next_order_number + 1
   where id = p_company returning next_order_number - 1 into n;
  return n;
end $$;

-- -----------------------------------------------------------------------------
-- Funciones del portal (comercios)
-- -----------------------------------------------------------------------------

create function private.is_client_member(cid uuid, client text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.client_members cm
    join public.clients c on c.company_id = cm.company_id and c.id = cm.client_id and c.active
    where cm.company_id = cid and cm.client_id = client and cm.user_id = (select auth.uid())
  );
$$;

-- Precio por unidad base para la lista del cliente (misma regla que la app).
create function private.unit_price(cid uuid, list_id text, prod_id text) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select lp.price from public.price_list_prices lp
      where lp.company_id = cid and lp.price_list_id = list_id and lp.product_id = prod_id),
    (select round(p.price * (1 + coalesce(l.adjustment_pct, 0) / 100), 2)
       from public.products p
       left join public.price_lists l on l.company_id = cid and l.id = list_id
      where p.company_id = cid and p.id = prod_id)
  );
$$;

-- Los comercios de los que el usuario es comprador (una fila por distribuidora).
create function public.portal_mis_comercios()
returns table (company_id uuid, company_name text, company_slug text, client_id text, client_name text)
language sql stable security definer set search_path = '' as $$
  select co.id, co.name, co.slug, c.id, c.name
    from public.client_members cm
    join public.clients c on c.company_id = cm.company_id and c.id = cm.client_id and c.active
    join public.companies co on co.id = cm.company_id
   where cm.user_id = (select auth.uid())
   order by co.name, c.name;
$$;

-- Catálogo con los precios del cliente. Sin costo ni stock exacto: solo "disponible".
create function public.portal_catalogo(p_company uuid, p_client text)
returns table (
  product_id text, sku text, name text, brand text, category text, description text,
  size text, base_unit text, image_url text, available boolean, presentations jsonb
)
language plpgsql stable security definer set search_path = '' as $$
declare list_id text;
begin
  if not private.is_client_member(p_company, p_client) then raise exception 'Sin acceso a este comercio'; end if;
  select c.price_list_id into list_id from public.clients c where c.company_id = p_company and c.id = p_client;
  return query
    select p.id, p.sku, p.name, p.brand, cat.name, p.description, p.size, p.base_unit, p.image_url,
           (p.stock - p.reserved) > 0,
           coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', pr->>'id',
                      'name', pr->>'name',
                      'factor', (pr->>'factor')::numeric,
                      'price', round(private.unit_price(p_company, list_id, p.id)
                                     * (pr->>'factor')::numeric
                                     * (1 - coalesce((pr->>'discountPct')::numeric, 0) / 100), 2)
                    ) order by ord)
               from jsonb_array_elements(p.presentations) with ordinality as x(pr, ord)
           ), '[]'::jsonb)
      from public.products p
      join public.categories cat on cat.company_id = p.company_id and cat.id = p.category_id
     where p.company_id = p_company and p.active
     order by cat.name, p.name;
end $$;

-- Pedidos del cliente, con sus ítems y total.
create function public.portal_pedidos(p_company uuid, p_client text)
returns table (
  order_id text, number integer, status text, created_at timestamptz, delivery_date date,
  notes text, total numeric, items jsonb
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_client_member(p_company, p_client) then raise exception 'Sin acceso a este comercio'; end if;
  return query
    select o.id, o.number, o.status, o.created_at, o.delivery_date, o.notes,
           round(coalesce(sum(i.quantity * i.unit_price), 0) * (1 - o.discount_pct / 100), 2),
           coalesce(jsonb_agg(jsonb_build_object(
             'product_name', i.product_name, 'presentation_name', i.presentation_name,
             'quantity', i.quantity, 'unit_price', i.unit_price) order by i.position)
             filter (where i.id is not null), '[]'::jsonb)
      from public.orders o
      left join public.order_items i on i.company_id = o.company_id and i.order_id = o.id
     where o.company_id = p_company and o.client_id = p_client
     group by o.company_id, o.id
     order by o.created_at desc;
end $$;

-- Saldo de la cuenta: entregado menos cobrado.
create function public.portal_saldo(p_company uuid, p_client text) returns numeric
language plpgsql stable security definer set search_path = '' as $$
declare entregado numeric; cobrado numeric;
begin
  if not private.is_client_member(p_company, p_client) then raise exception 'Sin acceso a este comercio'; end if;
  select coalesce(sum(t.total), 0) into entregado from (
    select round(sum(i.quantity * i.unit_price) * (1 - o.discount_pct / 100), 2) as total
      from public.orders o
      join public.order_items i on i.company_id = o.company_id and i.order_id = o.id
     where o.company_id = p_company and o.client_id = p_client and o.status = 'entregado'
     group by o.id, o.discount_pct
  ) t;
  select coalesce(sum(amount), 0) into cobrado
    from public.payments where company_id = p_company and client_id = p_client;
  return round(entregado - cobrado, 2);
end $$;

-- Crea un pedido desde el portal. p_items: [{ "product_id", "presentation_id", "quantity" }].
-- Los precios se calculan acá con la lista del cliente.
create function public.portal_crear_pedido(p_company uuid, p_client text, p_items jsonb, p_notes text default '')
returns table (order_id text, number integer)
language plpgsql security definer set search_path = '' as $$
declare
  cl public.clients%rowtype;
  n integer;
  oid text := gen_random_uuid()::text;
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

  select * into cl from public.clients c where c.company_id = p_company and c.id = p_client;

  update public.companies set next_order_number = next_order_number + 1
   where id = p_company
   returning next_order_number - 1, coalesce(settings #>> '{orders,portalInitialStatus}', 'recibido')
   into n, st;
  if st not in ('recibido', 'pendiente_revision') then st := 'recibido'; end if;

  insert into public.orders (id, company_id, number, client_id, channel, status, notes, delivery_address, price_list_id, history)
  values (oid, p_company, n, p_client, 'portal', st, left(coalesce(p_notes, ''), 1000), cl.address, cl.price_list_id,
          jsonb_build_array(jsonb_build_object(
            'id', gen_random_uuid()::text, 'at', now(), 'type', 'creado',
            'description', 'Pedido creado desde el portal', 'actor', 'Portal: ' || cl.name)));

  for it in select * from jsonb_array_elements(p_items) loop
    qty := (it->>'quantity')::numeric;
    if qty is null or qty <= 0 or qty > 100000 then raise exception 'Cantidad inválida'; end if;

    select * into prod from public.products p
     where p.company_id = p_company and p.id = it->>'product_id' and p.active;
    if not found then raise exception 'Producto no disponible'; end if;

    select x into pres from jsonb_array_elements(prod.presentations) x where x->>'id' = it->>'presentation_id';
    if pres is null then raise exception 'Presentación inválida'; end if;

    unit := round(private.unit_price(p_company, cl.price_list_id, prod.id)
                  * (pres->>'factor')::numeric
                  * (1 - coalesce((pres->>'discountPct')::numeric, 0) / 100), 2);

    insert into public.order_items (company_id, order_id, position, product_id, presentation_id, quantity,
                                    unit_price, list_price, unit_cost, product_name, presentation_name, factor, sku)
    values (p_company, oid, pos, prod.id, pres->>'id', qty, unit, unit,
            round(prod.cost * (pres->>'factor')::numeric, 2), prod.name, pres->>'name', (pres->>'factor')::numeric, prod.sku);
    pos := pos + 1;
  end loop;

  insert into public.audit_log (company_id, entity, action, description, ref_id)
  values (p_company, 'pedido', 'alta', 'Pedido #' || n || ' desde el portal (' || cl.name || ')', oid);

  return query select oid, n;
end $$;

-- El comercio cancela un pedido que la distribuidora todavía no confirmó.
create function public.portal_cancelar_pedido(p_company uuid, p_client text, p_order text) returns void
language plpgsql security definer set search_path = '' as $$
declare cname text;
begin
  if not private.is_client_member(p_company, p_client) then raise exception 'Sin acceso a este comercio'; end if;
  select name into cname from public.clients where company_id = p_company and id = p_client;
  update public.orders
     set status = 'cancelado', updated_at = now(),
         history = history || jsonb_build_array(jsonb_build_object(
           'id', gen_random_uuid()::text, 'at', now(), 'type', 'estado',
           'description', 'Cancelado por el comercio', 'actor', 'Portal: ' || cname))
   where company_id = p_company and id = p_order and client_id = p_client
     and status in ('recibido', 'pendiente_revision');
  if not found then raise exception 'El pedido ya no se puede cancelar'; end if;
end $$;

-- -----------------------------------------------------------------------------
-- Permisos de ejecución: solo usuarios con sesión; las funciones internas, nadie.
-- -----------------------------------------------------------------------------

revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.is_member(uuid), private.has_role(uuid, text[]) to authenticated;

revoke execute on function
  public.crear_distribuidora(text, text),
  public.siguiente_numero_pedido(uuid),
  public.portal_mis_comercios(),
  public.portal_catalogo(uuid, text),
  public.portal_pedidos(uuid, text),
  public.portal_saldo(uuid, text),
  public.portal_crear_pedido(uuid, text, jsonb, text),
  public.portal_cancelar_pedido(uuid, text, text)
from public, anon;

grant execute on function
  public.crear_distribuidora(text, text),
  public.siguiente_numero_pedido(uuid),
  public.portal_mis_comercios(),
  public.portal_catalogo(uuid, text),
  public.portal_pedidos(uuid, text),
  public.portal_saldo(uuid, text),
  public.portal_crear_pedido(uuid, text, jsonb, text),
  public.portal_cancelar_pedido(uuid, text, text)
to authenticated;
