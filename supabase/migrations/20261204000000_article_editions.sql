begin;
alter table public.articles
  add column locale text not null default 'ja' check (locale in ('ja', 'en')),
  add column translation_group uuid;
alter table public.articles drop constraint articles_slug_unique;
alter table public.articles add constraint articles_locale_slug_unique unique (locale, slug);
alter table public.articles add constraint articles_translation_locale_unique unique (translation_group, locale);

-- Lock the source row so concurrent requests cannot create two sibling editions.
create function public.create_article_edition_draft(source_id uuid)
returns uuid language plpgsql set search_path = '' as $edition$
declare
  source public.articles%rowtype;
  group_id uuid;
  edition_id uuid;
begin
  select * into strict source from public.articles where id = source_id for update;
  if source.status not in ('READY_FOR_REVIEW', 'APPROVED', 'PUBLISHED') then
    raise exception 'Source article is not eligible to seed a sibling edition';
  end if;
  group_id := coalesce(source.translation_group, source.id);
  update public.articles set translation_group = group_id
    where id = source.id and translation_group is null;
  insert into public.articles
    (slug, locale, translation_group, title, summary, body, category, source_urls, status)
  values
    (source.slug, case when source.locale = 'ja' then 'en' else 'ja' end,
     group_id, '', '', '', source.category, source.source_urls, 'DRAFT')
  on conflict (translation_group, locale) do nothing
  returning id into edition_id;
  return edition_id;
end $edition$;

create function public.approve_article_editions(group_id uuid)
returns setof uuid language plpgsql set search_path = '' as $edition$
begin
  perform id from public.articles where translation_group = group_id order by id for update;
  if (select count(*) from public.articles where translation_group = group_id and status = 'READY_FOR_REVIEW' and proposed_body is null) <> 2 then
    return;
  end if;
  return query update public.articles set status = 'APPROVED'
    where translation_group = group_id and status = 'READY_FOR_REVIEW'
    returning id;
end $edition$;

revoke all on function public.create_article_edition_draft(uuid), public.approve_article_editions(uuid)
  from public, anon, authenticated;
grant execute on function public.create_article_edition_draft(uuid), public.approve_article_editions(uuid)
  to service_role;
commit;
