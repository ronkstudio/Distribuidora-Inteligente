-- =============================================================================
-- Ficha de contacto en el portal de los comercios: además de teléfono, WhatsApp y
-- email, la tienda recibe la dirección, el responsable y el horario de atención
-- de la distribuidora. Solo se agrega información pública de la distribuidora.
-- =============================================================================

begin;

create or replace function public.portal_tienda(p_company uuid, p_client text) returns jsonb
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
      'address', coalesce(co.settings ->> 'address', ''),
      'contactName', coalesce(co.settings ->> 'contactName', ''),
      'hours', coalesce(co.settings ->> 'hours', ''),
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

commit;
