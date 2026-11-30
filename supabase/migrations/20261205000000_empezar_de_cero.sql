-- =============================================================================
-- Empezar de cero: el dueño borra productos, clientes, pedidos, cobros, listas,
-- movimientos e historial de su distribuidora (por ejemplo, los datos de ejemplo
-- con los que la creó). Se conservan la distribuidora, el equipo, las
-- invitaciones y la configuración; los datos de contacto que son los de ejemplo
-- se vacían para que no lleguen a los comercios.
--
-- La numeración de pedidos sigue desde donde estaba (no se repiten números).
-- =============================================================================

begin;

create function public.empezar_de_cero(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  demo constant jsonb := '{
    "businessName": "Distribuidora Central",
    "address": "Av. Juan B. Justo 4500, Morón, Buenos Aires",
    "phone": "11 4000-1234",
    "whatsapp": "11 5000-1234",
    "email": "ventas@distribuidoracentral.demo.local",
    "contactName": "Martín Álvarez"
  }';
  s jsonb;
  k text;
begin
  if private.my_role(p_company) is distinct from 'dueno' then
    raise exception 'Tu rol no permite borrar los datos: solo el dueño puede hacerlo' using errcode = '42501';
  end if;

  -- De hijos a padres (los pedidos se llevan sus renglones; los comercios, sus accesos al portal).
  delete from public.payments            where company_id = p_company;
  delete from public.orders              where company_id = p_company;
  delete from public.inventory_movements where company_id = p_company;
  delete from public.price_changes       where company_id = p_company;
  delete from public.clients             where company_id = p_company;
  delete from public.price_list_prices   where company_id = p_company;
  delete from public.products            where company_id = p_company;
  delete from public.price_lists         where company_id = p_company;
  delete from public.categories          where company_id = p_company;
  delete from public.audit_log           where company_id = p_company;

  insert into public.price_lists (company_id, id, name, kind, description, adjustment_pct)
  values (p_company, 'pl_general', 'Lista general', 'mayorista', 'Precio base de cada producto', 0);

  select settings into s from public.companies where id = p_company for update;
  for k in select jsonb_object_keys(demo) loop
    if s ->> k = demo ->> k and k <> 'businessName' then
      s := jsonb_set(s, array[k], '""');
    end if;
  end loop;
  s := (s - 'dataVersion') || jsonb_build_object('delivery', jsonb_build_object('zones', '[]'::jsonb, 'cutoffHour', coalesce((s #>> '{delivery,cutoffHour}')::int, 18)));

  update public.companies
     set settings = s, data_version = data_version + 1
   where id = p_company;

  insert into public.audit_log (company_id, entity, action, description)
  values (p_company, 'configuracion', 'modificacion', 'Se borraron los datos para empezar de cero');
end $$;

revoke execute on function public.empezar_de_cero(uuid) from public, anon;
grant execute on function public.empezar_de_cero(uuid) to authenticated;

commit;
