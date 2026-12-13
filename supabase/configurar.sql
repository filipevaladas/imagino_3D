-- Imagino 3D Gestor: preparar a base de dados.
-- Corre este script UMA vez no Supabase: SQL Editor → New query → cola tudo → Run.
-- Pode ser repetido sem estragar nada.

-- 1. Tabela única onde ficam todos os registos do gestor (vendas, produtos, clientes, ...)
create table if not exists public.docs (
  col        text        not null,                 -- coleção: vendas, produtos, config, ...
  id         text        not null,                 -- identificador do registo
  data       jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (col, id)
);
alter table public.docs replica identity full;

-- 2. Só quem tem conta (tu e a Marta) pode ler e escrever
alter table public.docs enable row level security;
drop policy if exists "contas leem"     on public.docs;
drop policy if exists "contas criam"    on public.docs;
drop policy if exists "contas alteram"  on public.docs;
drop policy if exists "contas apagam"   on public.docs;
create policy "contas leem"    on public.docs for select to authenticated using (true);
create policy "contas criam"   on public.docs for insert to authenticated with check (true);
create policy "contas alteram" on public.docs for update to authenticated using (true) with check (true);
create policy "contas apagam"  on public.docs for delete to authenticated using (true);
revoke all on public.docs from anon;
grant select, insert, update, delete on public.docs to authenticated;

-- 3. Alterações em tempo real entre dispositivos
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- 4. Ficheiros (fotos dos produtos, anexos): pasta "ficheiros".
--    Cada ficheiro tem um nome aleatório impossível de adivinhar; só contas podem enviar ou apagar.
insert into storage.buckets (id, name, public)
values ('ficheiros', 'ficheiros', true)
on conflict (id) do update set public = true;
drop policy if exists "contas enviam ficheiros"  on storage.objects;
drop policy if exists "contas alteram ficheiros" on storage.objects;
drop policy if exists "contas apagam ficheiros"  on storage.objects;
drop policy if exists "contas leem ficheiros"    on storage.objects;
create policy "contas leem ficheiros"    on storage.objects for select to authenticated using (bucket_id = 'ficheiros');
create policy "contas enviam ficheiros"  on storage.objects for insert to authenticated with check (bucket_id = 'ficheiros');
create policy "contas alteram ficheiros" on storage.objects for update to authenticated using (bucket_id = 'ficheiros');
create policy "contas apagam ficheiros"  on storage.objects for delete to authenticated using (bucket_id = 'ficheiros');

select 'Base de dados pronta' as resultado;
