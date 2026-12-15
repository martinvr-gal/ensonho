begin;

alter table public.listings add column sold_at timestamptz;
alter table public.listings drop constraint if exists listings_status_check;
alter table public.listings add constraint listings_status_check
    check (status in ('draft', 'pending_review', 'published', 'archived', 'sold'));
alter table public.listings add constraint listings_sold_at_check
    check ((status = 'sold') = (sold_at is not null));

create table public.favorite_alerts (
    id uuid primary key,
    user_id uuid not null references public.user_profiles(id) on delete cascade,
    listing_key uuid not null,
    listing_title varchar(160) not null,
    kind varchar(30) not null,
    price_kind varchar(20),
    previous_amount numeric(18, 2),
    previous_currency varchar(3),
    current_amount numeric(18, 2),
    current_currency varchar(3),
    created_at timestamptz not null,
    read_at timestamptz,
    deleted_at timestamptz
);
alter table public.favorite_alerts enable row level security;
create index favorite_alerts_user_idx on public.favorite_alerts (user_id, created_at desc);

commit;
