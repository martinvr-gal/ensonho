begin;

do $$
begin
    if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'user_profiles' and column_name = 'subscription_plan'
    ) then
        alter table public.user_profiles add column subscription_plan varchar(20) not null default 'free'
            check (subscription_plan in ('free', 'benzaiten', 'daikokuten'));
        alter table public.user_profiles add column extra_agents integer not null default 0 check (extra_agents >= 0);
        alter table public.user_profiles add column extra_mega_promotions integer not null default 0 check (extra_mega_promotions >= 0);
        alter table public.user_profiles add constraint user_profiles_subscription_limits_check
            check ((subscription_plan != 'free' or (extra_agents = 0 and extra_mega_promotions = 0)) and
                   (subscription_plan != 'benzaiten' or extra_agents <= 5));

        delete from public.message_templates
        where owner_id in (
            select ur.user_id from public.user_roles ur
            join public.roles r on r.id = ur.role_id where r.name = 'owner'
        );
    end if;
end $$;

commit;
