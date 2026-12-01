-- Retire random Wikipedia discoveries that were incorrectly queued as general information.
-- Preserve their rows as failed history; do not delete user data.
update public.autonomous_research_jobs j
set durum='failed',
    son_hata='Rastgele Wikipedia konu keşfi kapatıldı; bu kayıt müfredat araştırma kuyruğunun dışında bırakıldı.',
    completed_at=coalesce(j.completed_at,now()),
    updated_at=now()
from public.topics t
where j.topic_id=t.id
  and j.durum in ('pending','running')
  and t.category='Genel Bilgiler'
  and t.source_url like 'https://tr.wikipedia.org/wiki/%'
  and not exists (select 1 from public.bilgiler b where b.topic_id=t.id);

update public.topics t
set status='failed',
    error_message='Rastgele Wikipedia konu keşfi kapatıldı; müfredat dışı kayıt arşivlendi.',
    updated_at=now()
where t.category='Genel Bilgiler'
  and t.source_url like 'https://tr.wikipedia.org/wiki/%'
  and t.status='pending'
  and not exists (select 1 from public.bilgiler b where b.topic_id=t.id);

-- Create explicit folders for legacy, already-collected Biology content.
insert into public.topics(topic,topic_key,status,category)
values
 ('Enzimler',private.normalize_topic_key('Enzimler'),'done','Biyoloji'),
 ('Fotosentez',private.normalize_topic_key('Fotosentez'),'done','Biyoloji')
on conflict(topic_key) do update
set category=excluded.category,
    status=case when public.topics.status='done' then 'done' else excluded.status end,
    updated_at=now();

-- Attach legacy unlinked chunks to their real subject/topic folders.
update public.bilgiler b
set topic_id=t.id, updated_at=now()
from public.topics t
where b.topic_id is null
  and (
    private.normalize_topic_key(coalesce(b.konu,''))=t.topic_key
    or (lower(btrim(coalesce(b.konu,''))) in ('1. dünya savaşı','world war i') and t.topic_key=private.normalize_topic_key('Birinci Dünya Savaşı'))
  );

-- Give the user a fresh manual-run window after correcting the broken worker.
update private.public_action_limits
set request_count=0, window_started_at=now()
where action='research_run';
