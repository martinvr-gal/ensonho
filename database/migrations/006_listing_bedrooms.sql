alter table public.listings add column if not exists bedrooms smallint;

do $$
begin
    if not exists (select 1 from pg_constraint where conrelid = 'public.listings'::regclass and conname = 'listings_bedrooms_valid') then
        alter table public.listings add constraint listings_bedrooms_valid
            check (bedrooms is null or bedrooms between 0 and 50);
    end if;
end $$;
