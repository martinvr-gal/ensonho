import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { HomeListing } from "../app/api";
import { currencySymbols, formatPrice, listingPrice, priceReduction, selectedPrice, type Currency } from "../app/currency";
import { matchesSearch, parsePagination, parseSearch, resolveSearchQuery, sortFavorites } from "../app/search";
import { beginLoading, hasPendingLoading } from "../app/loading-state";

const home: HomeListing = {
  id: "1", seller_name: "owner", status: "published", title: "Test", description: "", mode: "both", city: "Kyoto", prefecture: "Kyoto",
  location: null, images: [], sale_price_jpy: null, monthly_rent_jpy: null,
  sale_price_amount: "1100", sale_price_currency: "USD",
  monthly_rent_amount: "16000", monthly_rent_currency: "JPY",
  original_sale_price_amount: null, original_sale_price_currency: null,
  original_monthly_rent_amount: null, original_monthly_rent_currency: null,
  building_size_m2: 100, land_size_m2: null, bedrooms: 3, construction_year: null,
  garage: false, availability_months: null, storage_size_m2: null, published_at: null,
};
const rates = { base: "EUR" as const, date: "2026-11-12", checked_at: "2026-11-12T12:00:00Z", rates: { EUR: 1, USD: 1.1, JPY: 160 } };

test("overlapping loading operations remain pending until all finish", () => {
  const first = beginLoading();
  const second = beginLoading();
  first();
  first();
  assert.equal(hasPendingLoading(), true);
  second();
  assert.equal(hasPendingLoading(), false);
});

test("detail price shows only the selected currency, or the publication currency when rates are unavailable", () => {
  assert.equal(selectedPrice("1100", "USD", "EUR", "en", rates), formatPrice(1000, "EUR", "en"));
  assert.equal(selectedPrice("1100", "USD", "USD", "en", rates), formatPrice(1100, "USD", "en"));
  assert.equal(selectedPrice("1100", "USD", "EUR", "en", null), formatPrice(1100, "USD", "en"));
  assert.equal(selectedPrice(null, null, "EUR", "en", rates), null);
});

test("favorite ordering separates sale and rent, handles currencies and keeps missing values last", () => {
  const a = { ...home, id: "a", sale_price_amount: "100", sale_price_currency: "EUR" as const, monthly_rent_amount: "200", monthly_rent_currency: "EUR" as const, bedrooms: 3, building_size_m2: 80, prefecture: "Osaka" };
  const b = { ...home, id: "b", sale_price_amount: "110", sale_price_currency: "USD" as const, monthly_rent_amount: "16000", monthly_rent_currency: "JPY" as const, bedrooms: 1, building_size_m2: 120, prefecture: "Kyoto" };
  const c = { ...home, id: "c", sale_price_amount: null, sale_price_currency: null, monthly_rent_amount: null, monthly_rent_currency: null, bedrooms: null, building_size_m2: null, prefecture: null };
  const items = [b, a, c];
  const ids = (sort: Parameters<typeof sortFavorites>[1]) => sortFavorites(items, sort, rates, "en")?.map((item) => item.id);
  assert.deepEqual(ids("sale_asc"), ["b", "a", "c"]);
  assert.deepEqual(ids("sale_desc"), ["a", "b", "c"]);
  assert.deepEqual(ids("rent_asc"), ["b", "a", "c"]);
  assert.deepEqual(ids("rent_desc"), ["a", "b", "c"]);
  assert.deepEqual(ids("bedrooms_asc"), ["b", "a", "c"]);
  assert.deepEqual(ids("bedrooms_desc"), ["a", "b", "c"]);
  assert.deepEqual(ids("area_asc"), ["a", "b", "c"]);
  assert.deepEqual(ids("area_desc"), ["b", "a", "c"]);
  assert.deepEqual(ids("prefecture_asc"), ["b", "a", "c"]);
  assert.deepEqual(ids("prefecture_desc"), ["a", "b", "c"]);
  assert.equal(sortFavorites(items, "sale_desc", null, "en"), null);
});

test("price reductions use the original price and convert different currencies", () => {
  assert.equal(priceReduction("75", "EUR", "100", "EUR", null, "en"), "25%");
  assert.equal(priceReduction("88", "USD", "100", "EUR", rates, "en"), "20%");
  assert.equal(priceReduction("88", "USD", "100", "EUR", null, "en"), null);
  assert.equal(priceReduction("100", "EUR", "100", "EUR", rates, "en"), null);
  assert.equal(priceReduction("110", "EUR", "100", "EUR", rates, "en"), null);
  assert.equal(priceReduction("99.999", "EUR", "100", "EUR", null, "en"), "<0.01%");
  assert.equal(priceReduction(null, null, "100", "EUR", rates, "en"), null);
});

test("restores the last valid search only when the URL has no query", () => {
  const saved = "?prefecture=Kyoto&mode=sale&page=2&per_page=5";
  assert.equal(resolveSearchQuery("", saved), saved);
  assert.equal(resolveSearchQuery("?prefecture=&mode=all", saved), "?prefecture=&mode=all");
  assert.equal(resolveSearchQuery("?mode=invalid", saved), "?mode=invalid");
  assert.equal(resolveSearchQuery("", "?mode=invalid"), "");
  assert.equal(resolveSearchQuery("", null), "");
});

test("combines location, offer, size, bedrooms and converted price with inclusive limits", () => {
  const filters = parseSearch(new URLSearchParams("city=kyoto&prefecture=KYOTO&mode=sale&min_area=100&max_area=100&min_bedrooms=3&max_bedrooms=3&min_price=1000&max_price=1000&price_currency=EUR"));
  assert.ok(filters);
  assert.equal(matchesSearch(home, filters, rates), true);
  assert.equal(matchesSearch({ ...home, city: "Osaka" }, filters, rates), false);
  assert.equal(matchesSearch({ ...home, bedrooms: null }, filters, rates), false);
  assert.equal(matchesSearch({ ...home, building_size_m2: null }, filters, rates), false);
  assert.equal(matchesSearch(home, filters, null), false);
});

test("uses rent instead of sale when filtering rentals and keeps legacy location links", () => {
  const filters = parseSearch(new URLSearchParams("location=kyoto&mode=rent&min_price=100&max_price=100&price_currency=EUR"));
  assert.ok(filters);
  assert.equal(matchesSearch(home, filters, rates), true);
  assert.equal(matchesSearch({ ...home, mode: "sale" }, filters, rates), false);
  assert.equal(matchesSearch({ ...home, monthly_rent_amount: null }, filters, rates), false);
});

test("rejects malformed or ambiguous filter URLs", () => {
  for (const query of [
    "mode=all&min_price=1&price_currency=EUR", "mode=sale&min_price=1",
    "min_area=10&max_area=5", "min_bedrooms=1.5", "max_price=-1", "mode=invalid",
  ]) assert.equal(parseSearch(new URLSearchParams(query)), null);
});

test("accepts supported page sizes and safely defaults invalid pagination", () => {
  assert.deepEqual(parsePagination(new URLSearchParams()), { page: 1, pageSize: 10 });
  assert.deepEqual(parsePagination(new URLSearchParams("page=2&per_page=5")), { page: 2, pageSize: 5 });
  assert.deepEqual(parsePagination(new URLSearchParams("page=4&per_page=20")), { page: 4, pageSize: 20 });
  for (const query of ["page=0&per_page=100", "page=1.5&per_page=05", "page=999999999999999999999&per_page=bad"]) {
    assert.deepEqual(parsePagination(new URLSearchParams(query)), { page: 1, pageSize: 10 });
  }
});

test("formats original and converted prices with currency symbols in every language", () => {
  for (const locale of ["gl", "es", "en"]) {
    for (const currency of ["JPY", "USD", "EUR"] as Currency[]) {
      const formatted = formatPrice(12345, currency, locale);
      assert.ok(formatted.includes(currencySymbols[currency]));
      assert.doesNotMatch(formatted, /JPY|JP¥|USD|US\$/);
    }
    const converted = listingPrice("1100", "USD", "JPY", locale, rates, { approximate: "Aprox.", originalCurrency: "original" });
    assert.ok(converted);
    assert.ok(converted.includes("¥"));
    assert.ok(converted.includes("$"));
    assert.doesNotMatch(converted, /JPY|JP¥|USD|US\$/);
  }
});
