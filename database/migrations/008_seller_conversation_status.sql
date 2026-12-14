begin;

alter table public.conversations drop constraint if exists conversations_status_check;
update public.conversations
set status = 'inquiry'
where status in ('visit', 'negotiation', 'not_interested');
alter table public.conversations
    add constraint conversations_status_check check (status in ('inquiry', 'formal_interest', 'closed'));

commit;
