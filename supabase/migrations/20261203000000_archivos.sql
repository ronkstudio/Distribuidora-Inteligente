-- =============================================================================
-- Fotos de productos y adjuntos de pedidos en Supabase Storage (en vez de dentro de la base).
--
--   productos  público (las fotos se ven en el portal de los comercios); solo sube y borra
--              administración de esa distribuidora. Nombres únicos por subida.
--   adjuntos   privado: fotos de pedidos, remitos, PDFs. Solo los ve el equipo de esa
--              distribuidora, con enlaces temporales.
--
-- Cada archivo vive en una carpeta con el id de la distribuidora: <company_id>/...
-- =============================================================================

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('productos', 'productos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('adjuntos', 'adjuntos', false, 10485760,
   array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf', 'text/plain', 'text/csv'])
on conflict (id) do nothing;

-- Se compara como texto: una ruta mal formada da "sin permiso", no un error.
create function private.member_of_path(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
     where m.company_id::text = split_part(path, '/', 1) and m.user_id = (select auth.uid())
  );
$$;

create function private.admin_of_path(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
     where m.company_id::text = split_part(path, '/', 1) and m.user_id = (select auth.uid())
       and m.role in ('dueno', 'administracion')
  );
$$;

revoke execute on function private.member_of_path(text), private.admin_of_path(text) from public, anon;
grant execute on function private.member_of_path(text), private.admin_of_path(text) to authenticated;

-- Fotos de productos.
create policy "equipo ve las fotos de sus productos" on storage.objects
  for select to authenticated using (bucket_id = 'productos' and private.member_of_path(name));
create policy "administración sube fotos de productos" on storage.objects
  for insert to authenticated with check (bucket_id = 'productos' and private.admin_of_path(name));
create policy "administración borra fotos de productos" on storage.objects
  for delete to authenticated using (bucket_id = 'productos' and private.admin_of_path(name));

-- Adjuntos de pedidos: los ve y sube todo el equipo (el chofer saca foto del remito);
-- los borra administración.
create policy "equipo ve los adjuntos" on storage.objects
  for select to authenticated using (bucket_id = 'adjuntos' and private.member_of_path(name));
create policy "equipo sube adjuntos" on storage.objects
  for insert to authenticated with check (bucket_id = 'adjuntos' and private.member_of_path(name));
create policy "administración borra adjuntos" on storage.objects
  for delete to authenticated using (bucket_id = 'adjuntos' and private.admin_of_path(name));

commit;
