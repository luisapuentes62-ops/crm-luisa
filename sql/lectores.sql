-- Personas que ven TODOS los accesos (solo ver, no editar). Se marcan desde Equipo → Quién puede entrar al CRM.
create table if not exists public.crm_lectores (email text primary key);
alter table public.crm_lectores enable row level security;
revoke all on public.crm_lectores from anon, authenticated;

create or replace function public.es_lector_crm()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.crm_lectores where lower(email) = lower(coalesce(auth.jwt()->>'email','')));
$$;
revoke all on function public.es_lector_crm() from public, anon;
grant execute on function public.es_lector_crm() to authenticated;

drop policy if exists "accesos: ver los propios" on public.accesos;
create policy "accesos: ver los propios" on public.accesos for select to authenticated
  using (public.es_admin_crm() or public.es_lector_crm() or lower(coalesce(auth.jwt()->>'email','')) = any (select lower(x) from unnest(permitidos) x));

create or replace function public.puede_ver_acceso(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_admin_crm() or public.es_lector_crm() or exists (
    select 1 from public.accesos a where a.id = p_id
      and lower(coalesce(auth.jwt()->>'email','')) = any (select lower(x) from unnest(a.permitidos) x));
$$;
revoke all on function public.puede_ver_acceso(uuid) from public, anon;

-- Para agregar a alguien a mano: insert into public.crm_lectores(email) values ('correo@ejemplo.com');
