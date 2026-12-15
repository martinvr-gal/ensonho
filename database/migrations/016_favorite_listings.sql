begin;

create table public.favorite_listings (
    user_id uuid not null references public.user_profiles(id) on delete cascade,
    listing_id uuid not null references public.listings(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (user_id, listing_id)
);
alter table public.favorite_listings enable row level security;
create index favorite_listings_listing_id_idx on public.favorite_listings (listing_id);

commit;
