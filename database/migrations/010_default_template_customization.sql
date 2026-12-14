begin;
alter table public.message_templates add column if not exists default_key varchar(20);
create unique index if not exists uq_message_template_default_idx
    on public.message_templates (owner_id, default_key);
commit;
