begin;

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
        delete from public.user_roles
        where user_id = new.id
          and role_id = (select id from public.roles where name = 'client');
    end if;
    return new;
end;
$$;

delete from public.user_roles client_role
using public.roles client, public.user_roles advertiser_role, public.roles advertiser
where client_role.role_id = client.id and client.name = 'client'
  and advertiser_role.user_id = client_role.user_id
  and advertiser_role.role_id = advertiser.id and advertiser.name = 'owner';

commit;
