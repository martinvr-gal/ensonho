import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { HomeListing } from "../app/api";
import { currencySymbols, formatPrice, listingPrice, type Currency } from "../app/currency";
import { matchesSearch, parsePagination, parseSearch, resolveSearchQuery } from "../app/search";

const home: HomeListing = {
  id: "1", seller_name: "owner", status: "published", title: "Test", description: "", mode: "both", city: "Kyoto", prefecture: "Kyoto",
  location: null, images: [], sale_price_jpy: null, monthly_rent_jpy: null,
  sale_price_amount: "1100", sale_price_currency: "USD",
  monthly_rent_amount: "16000", monthly_rent_currency: "JPY",
  building_size_m2: 100, land_size_m2: null, bedrooms: 3, construction_year: null,
  garage: false, availability_months: null, storage_size_m2: null, published_at: null,
};
const rates = { base: "EUR" as const, date: "2026-11-12", checked_at: "2026-11-12T12:00:00Z", rates: { EUR: 1, USD: 1.1, JPY: 160 } };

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
