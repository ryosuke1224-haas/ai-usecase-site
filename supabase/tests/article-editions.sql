begin;
do $test$
declare
 a uuid := gen_random_uuid();
 b uuid;
 affected integer;
 s text := 'bilingual-fixture-' || gen_random_uuid()::text;
begin
 if has_function_privilege('anon','public.create_article_edition_draft(uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.approve_article_editions(uuid)','EXECUTE') then
   raise exception 'Client role could alter an edition';
 end if;
 insert into public.articles (id,slug,title,summary,body,category,status)
 values (a,s,'Synthetic title','Synthetic summary','Synthetic article','ai-news','READY_FOR_REVIEW');
 if (select locale from public.articles where id=a) <> 'ja' then raise exception 'Legacy locale default failed'; end if;
 select public.create_article_edition_draft(a) into b;
 if b is null or not exists(select 1 from public.articles where id=b and locale='en' and slug=s and translation_group=a and status='DRAFT') then
   raise exception 'English draft was not safely created';
 end if;
 if public.create_article_edition_draft(a) is not null then raise exception 'Duplicate sibling'; end if;
 select count(*) into affected from public.approve_article_editions(a);
 if affected <> 0 then raise exception 'An unreviewed draft bypassed approval'; end if;
 update public.articles set status='READY_FOR_REVIEW' where id=b;
 select count(*) into affected from public.approve_article_editions(a);
 if affected <> 2 or exists(select 1 from public.articles where translation_group=a and (status <> 'APPROVED' or published_at is not null)) then
   raise exception 'Paired approval failed or published implicitly';
 end if;
end $test$;
rollback;
select 'transactional fixtures passed' as validation;
