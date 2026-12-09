alter table public.listings
    add column if not exists sale_price_amount numeric(18, 2),
    add column if not exists sale_price_currency varchar(3),
    add column if not exists monthly_rent_amount numeric(18, 2),
    add column if not exists monthly_rent_currency varchar(3);

update public.listings
set sale_price_amount = sale_price_jpy, sale_price_currency = 'JPY'
where sale_price_amount is null and sale_price_jpy is not null;

update public.listings
set monthly_rent_amount = monthly_rent_jpy, monthly_rent_currency = 'JPY'
where monthly_rent_amount is null and monthly_rent_jpy is not null;

do $$
begin
    if not exists (select 1 from pg_constraint where conrelid = 'public.listings'::regclass and conname = 'listings_original_prices_valid') then
        alter table public.listings add constraint listings_original_prices_valid check (
            ((sale_price_amount is null and sale_price_currency is null) or
             (sale_price_amount is not null and sale_price_amount > 0 and sale_price_currency is not null and sale_price_currency in ('JPY', 'USD', 'EUR')))
            and ((monthly_rent_amount is null and monthly_rent_currency is null) or
                 (monthly_rent_amount is not null and monthly_rent_amount > 0 and monthly_rent_currency is not null and monthly_rent_currency in ('JPY', 'USD', 'EUR')))
            and (mode in ('sale', 'both') or sale_price_amount is null)
            and (mode in ('rent', 'both') or monthly_rent_amount is null)
        );
    end if;
end $$;
