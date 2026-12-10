insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('publication-media','publication-media',false,5242880,array['image/jpeg']) on conflict(id) do nothing;
create policy publication_media_no_direct_access on storage.objects as restrictive for all to anon,authenticated using (bucket_id <> 'publication-media') with check (bucket_id <> 'publication-media');
alter table public.social_publications add column media_path text, add column instagram_container_id text;
alter table public.social_publications add constraint publication_media_tenant_path check (media_path is null or (provider='instagram' and media_path ~ ('^'||organization_id::text||'/[0-9a-f-]{36}\\.jpg$')));
alter table public.social_publications add constraint publication_container_id_format check (instagram_container_id is null or (provider='instagram' and instagram_container_id ~ '^[0-9]+$'));
