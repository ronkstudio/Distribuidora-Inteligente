-- =============================================================================
-- Panel de la plataforma (para quien ofrece el servicio, no para las distribuidoras).
--
--   private.platform_admins    quién administra la plataforma
--   private.platform_accounts  estado de cada distribuidora como cliente: prueba,
--                              activa, suspendida o baja; cuota mensual; notas
--   private.platform_payments  pagos de las distribuidoras, cargados a mano
--
-- Todo vive en el esquema "private" (no se expone por la API) y se usa solo a
-- través de las funciones plataforma_*, que exigen ser administrador de la
-- plataforma. El panel ve números de cada distribuidora (cantidad de pedidos,
-- clientes, última actividad), nunca sus productos, clientes ni pedidos.
--
-- Para sumarte como administrador (una vez, desde el editor SQL):
--   insert into private.platform_admins (user_id)
--   select id from auth.users where email = 'tu-email';
-- =============================================================================

begin;

create table private.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table private.platform_accounts (
  company_id  uuid primary key references public.companies(id) on delete cascade,
  status      text not null default 'prueba' check (status in ('prueba', 'activa', 'suspendida', 'baja')),
  monthly_fee numeric(12,2) not null default 0 check (monthly_fee >= 0),
  trial_until date,
  notes       text not null default '',
  updated_at  timestamptz not null default now()
);

create table private.platform_payments (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete set null,
  -- Se guarda el nombre: si la distribuidora se borra, el pago sigue identificable.
  company_name text not null,
  amount     numeric(12,2) not null check (amount > 0),
  paid_on    date not null default current_date,
  period     text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  method     text not null default 'transferencia' check (method in ('transferencia', 'efectivo', 'mercadopago', 'tarjeta', 'otro')),
  note       text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
create index on private.platform_payments (company_id, period);

alter table private.platform_admins   enable row level security;
alter table private.platform_accounts enable row level security;
alter table private.platform_payments enable row level security;

create function private.es_admin_plataforma() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.platform_admins a where a.user_id = (select auth.uid()));
$$;

create function private.exigir_admin_plataforma() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.es_admin_plataforma() then
    raise exception 'Solo para la administración de la plataforma' using errcode = '42501';
  end if;
end $$;

-- ¿Este usuario administra la plataforma? (para mostrar el acceso al panel)
create function public.plataforma_soy_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.es_admin_plataforma();
$$;

-- Lista de distribuidoras con su uso y su cuenta. Solo conteos y fechas.
create function public.plataforma_distribuidoras()
returns table (
  company_id uuid, name text, created_at timestamptz,
  owner_email text, members integer,
  products integer, clients integer, orders integer, orders_30d integer, portal_orders_30d integer,
  last_activity timestamptz,
  status text, monthly_fee numeric, trial_until date, notes text,
  paid_total numeric, last_paid_on date, last_period text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.exigir_admin_plataforma();
  return query
  select
    c.id, coalesce(c.settings ->> 'businessName', c.name), c.created_at,
    (select u.email::text from public.company_members m join auth.users u on u.id = m.user_id
      where m.company_id = c.id and m.role = 'dueno' order by m.created_at limit 1),
    (select count(*)::int from public.company_members m where m.company_id = c.id),
    (select count(*)::int from public.products p where p.company_id = c.id),
    (select count(*)::int from public.clients cl where cl.company_id = c.id),
    (select count(*)::int from public.orders o where o.company_id = c.id),
    (select count(*)::int from public.orders o where o.company_id = c.id and o.created_at > now() - interval '30 days'),
    (select count(*)::int from public.orders o where o.company_id = c.id and o.channel = 'portal' and o.created_at > now() - interval '30 days'),
    greatest(
      (select max(o.updated_at) from public.orders o where o.company_id = c.id),
      (select max(a.at) from public.audit_log a where a.company_id = c.id),
      c.created_at
    ),
    coalesce(pa.status, 'prueba'),
    coalesce(pa.monthly_fee, 0),
    coalesce(pa.trial_until, (c.created_at + interval '30 days')::date),
    coalesce(pa.notes, ''),
    coalesce((select sum(p.amount) from private.platform_payments p where p.company_id = c.id), 0),
    (select max(p.paid_on) from private.platform_payments p where p.company_id = c.id),
    (select max(p.period) from private.platform_payments p where p.company_id = c.id)
  from public.companies c
  left join private.platform_accounts pa on pa.company_id = c.id
  order by c.created_at desc;
end $$;

create function public.plataforma_guardar_cuenta(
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
end $$;

create function public.plataforma_pagos(p_company uuid default null)
returns table (id uuid, company_id uuid, company_name text, amount numeric, paid_on date, period text, method text, note text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.exigir_admin_plataforma();
  return query
  select p.id, p.company_id, coalesce(c.settings ->> 'businessName', c.name, p.company_name), p.amount, p.paid_on, p.period, p.method, p.note, p.created_at
    from private.platform_payments p
    left join public.companies c on c.id = p.company_id
   where p_company is null or p.company_id = p_company
   order by p.paid_on desc, p.created_at desc;
end $$;

create function public.plataforma_registrar_pago(
  p_company uuid, p_amount numeric, p_paid_on date, p_period text, p_method text, p_note text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  n text;
  new_id uuid;
begin
  perform private.exigir_admin_plataforma();
  select coalesce(settings ->> 'businessName', name) into n from public.companies where id = p_company;
  if n is null then raise exception 'La distribuidora no existe'; end if;
  insert into private.platform_payments (company_id, company_name, amount, paid_on, period, method, note, created_by)
  values (p_company, n, p_amount, coalesce(p_paid_on, current_date), p_period, coalesce(p_method, 'transferencia'), coalesce(p_note, ''), (select auth.uid()))
  returning id into new_id;
  return new_id;
end $$;

create function public.plataforma_borrar_pago(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.exigir_admin_plataforma();
  delete from private.platform_payments where id = p_id;
end $$;

revoke execute on function
  private.es_admin_plataforma(), private.exigir_admin_plataforma(),
  public.plataforma_soy_admin(), public.plataforma_distribuidoras(),
  public.plataforma_guardar_cuenta(uuid, text, numeric, date, text),
  public.plataforma_pagos(uuid),
  public.plataforma_registrar_pago(uuid, numeric, date, text, text, text),
  public.plataforma_borrar_pago(uuid)
from public, anon;

grant execute on function
  private.es_admin_plataforma(), private.exigir_admin_plataforma(),
  public.plataforma_soy_admin(), public.plataforma_distribuidoras(),
  public.plataforma_guardar_cuenta(uuid, text, numeric, date, text),
  public.plataforma_pagos(uuid),
  public.plataforma_registrar_pago(uuid, numeric, date, text, text, text),
  public.plataforma_borrar_pago(uuid)
to authenticated;

commit;
