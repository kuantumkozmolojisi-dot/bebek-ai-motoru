-- Allow the public knowledge view to read only the three curriculum subject folders.
grant select on table public.topics to anon, authenticated;
drop policy if exists "Public can read curriculum topic folders" on public.topics;
create policy "Public can read curriculum topic folders"
on public.topics
for select
to anon, authenticated
using (category in ('Biyoloji','Tarih','Edebiyat'));