create table if not exists public.conversations (
    id uuid primary key,
    listing_id uuid references public.listings(id) on delete set null,
    listing_key uuid not null,
    listing_title varchar(160) not null,
    buyer_id uuid not null references public.user_profiles(id),
    seller_id uuid not null references public.user_profiles(id),
    status varchar(30) not null,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    constraint uq_conversation_listing_buyer unique (listing_key, buyer_id),
    check (buyer_id <> seller_id),
    check (status in ('inquiry', 'visit', 'negotiation', 'closed', 'not_interested'))
);

create table if not exists public.conversation_messages (
    id uuid primary key,
    conversation_id uuid not null references public.conversations(id) on delete cascade,
    sender_id uuid not null references public.user_profiles(id),
    body text not null,
    created_at timestamptz not null,
    read_at timestamptz
);

create table if not exists public.conversation_status_history (
    id uuid primary key,
    conversation_id uuid not null references public.conversations(id) on delete cascade,
    changed_by uuid not null references public.user_profiles(id),
    status varchar(30) not null,
    created_at timestamptz not null
);

create index if not exists conversations_buyer_idx on public.conversations (buyer_id);
create index if not exists conversations_seller_idx on public.conversations (seller_id);
create index if not exists conversation_messages_conversation_idx on public.conversation_messages (conversation_id);
create index if not exists conversation_status_history_conversation_idx on public.conversation_status_history (conversation_id);

alter table public.conversations enable row level security;
alter table public.conversation_messages enable row level security;
alter table public.conversation_status_history enable row level security;
