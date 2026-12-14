create table if not exists public.message_templates (
    id uuid primary key,
    owner_id uuid not null references public.user_profiles(id) on delete cascade,
    title varchar(100) not null,
    body text not null,
    created_at timestamptz not null
);
create index if not exists message_templates_owner_id_idx on public.message_templates (owner_id);
alter table public.message_templates enable row level security;
