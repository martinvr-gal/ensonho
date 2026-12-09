begin;

alter table public.user_profiles add column if not exists username varchar(30);
create unique index if not exists user_profiles_username_lower_idx on public.user_profiles (lower(username));

with candidates as (
    select id, lower(name) as username, count(*) over (partition by lower(name)) as occurrences
    from public.user_profiles
    where username is null and lower(name) ~ '^[a-z0-9._-]{3,30}$'
)
update public.user_profiles p set username = c.username
from candidates c
where p.id = c.id and c.occurrences = 1
  and not exists (select 1 from public.user_profiles other where lower(other.username) = c.username);

alter table public.listing_imports add column if not exists source_owner_id uuid references public.user_profiles(id) on delete set null;
create table if not exists public.instagram_source_owners (
    source_account_id varchar(120) primary key,
    owner_id uuid not null references public.user_profiles(id) on delete cascade
);
alter table public.instagram_source_owners enable row level security;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare owner_role_id smallint;
begin
    insert into public.user_profiles (id, name, surname, email, phone_number, instagram_username, username)
    values (
        new.id,
        left(coalesce(new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), 120),
        left(coalesce(new.raw_user_meta_data ->> 'surname', ''), 120),
        new.email,
        left(coalesce(nullif(new.raw_user_meta_data ->> 'phone_number', ''), new.phone), 40),
        case when new.raw_user_meta_data ->> 'account_type' = 'owner'
             and new.raw_user_meta_data ->> 'instagram_username' ~ '^[a-z0-9._]{1,30}$'
             then new.raw_user_meta_data ->> 'instagram_username' else null end,
        case when lower(new.raw_user_meta_data ->> 'username') ~ '^[a-z0-9._-]{3,30}$'
             then lower(new.raw_user_meta_data ->> 'username') else null end
    )
    on conflict (id) do update set email = excluded.email;
    if new.raw_user_meta_data ->> 'account_type' = 'owner' then
        select id into owner_role_id from public.roles where name = 'owner';
        if owner_role_id is null then raise exception 'Owner role is missing'; end if;
        insert into public.user_roles (user_id, role_id)
        values (new.id, owner_role_id) on conflict do nothing;
    end if;
    return new;
end;
$$;

commit;
