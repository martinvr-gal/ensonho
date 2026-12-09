begin;

insert into public.roles (name)
values ('client'), ('owner'), ('admin')
on conflict (name) do nothing;

create or replace function public.assign_default_user_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.user_roles (user_id, role_id)
    select new.id, id from public.roles where name = 'client';
    if not found then
        raise exception 'Default client role is missing';
    end if;
    return new;
end;
$$;

drop trigger if exists on_user_profile_created on public.user_profiles;
create trigger on_user_profile_created
    after insert on public.user_profiles
    for each row execute function public.assign_default_user_role();

insert into public.user_roles (user_id, role_id)
select p.id, r.id
from public.user_profiles p
cross join public.roles r
where r.name = 'client'
  and not exists (select 1 from public.user_roles ur where ur.user_id = p.id)
on conflict do nothing;

commit;
