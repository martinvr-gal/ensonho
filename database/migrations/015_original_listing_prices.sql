begin;

alter table public.listings add column original_sale_price_amount numeric(18, 2);
alter table public.listings add column original_sale_price_currency varchar(3);
alter table public.listings add column original_monthly_rent_amount numeric(18, 2);
alter table public.listings add column original_monthly_rent_currency varchar(3);

update public.listings
set original_sale_price_amount = sale_price_amount,
    original_sale_price_currency = sale_price_currency,
    original_monthly_rent_amount = monthly_rent_amount,
    original_monthly_rent_currency = monthly_rent_currency
where status in ('published', 'archived');

commit;
