begin;
create table if not exists public.disabled_default_templates (
    owner_id uuid not null references public.user_profiles(id) on delete cascade,
    default_key varchar(20) not null,
    primary key (owner_id, default_key)
);
alter table public.disabled_default_templates enable row level security;
commit;
