begin;
alter table public.conversations drop constraint if exists conversations_status_check;
alter table public.conversations add constraint conversations_status_check
    check (status in ('inquiry', 'formal_interest', 'negotiation', 'closed', 'sale_failed'));
commit;
