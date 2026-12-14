begin;
alter table public.message_templates add column if not exists enabled boolean not null default true;
commit;
