-- Documentos adjuntos en las tareas (plan gratis de Supabase: 1 GB en total).
-- Carpeta privada "adjuntos": solo la ven, suben y borran las personas con sesión en el CRM.
-- Cada archivo queda en adjuntos/<id de la tarea>/<nombre>. Límite: 20 MB por archivo.
insert into storage.buckets (id, name, public, file_size_limit)
values ('adjuntos', 'adjuntos', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = 20971520;

drop policy if exists "adjuntos: equipo ve" on storage.objects;
create policy "adjuntos: equipo ve" on storage.objects for select to authenticated using (bucket_id = 'adjuntos');
drop policy if exists "adjuntos: equipo sube" on storage.objects;
create policy "adjuntos: equipo sube" on storage.objects for insert to authenticated with check (bucket_id = 'adjuntos');
drop policy if exists "adjuntos: equipo borra" on storage.objects;
create policy "adjuntos: equipo borra" on storage.objects for delete to authenticated using (bucket_id = 'adjuntos');
