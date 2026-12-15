import type { HomeListing } from "./api";
import { currencies, type Currency, type ExchangeRates } from "./currency";

type Range = { min: number | null; max: number | null };
export type SearchFilters = {
  location: string;
  city: string;
  prefecture: string;
  mode: "all" | "sale" | "rent";
  area: Range;
  bedrooms: Range;
  price: Range;
  priceCurrency: Currency | null;
};

const normalized = (value: string) => value.trim().normalize("NFKC").toLowerCase();
export const hasRange = (range: Range) => range.min !== null || range.max !== null;

export function resolveSearchQuery(current: string, saved: string | null): string {
  if (current) return current;
  return saved && parseSearch(new URLSearchParams(saved)) ? saved : "";
}

export function parsePagination(params: URLSearchParams) {
  const rawPage = params.get("page") || "";
  const parsedPage = /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const rawSize = params.get("per_page");
  const pageSize = rawSize === "5" ? 5 : rawSize === "20" ? 20 : 10;
  return { page, pageSize };
}

export function parseSearch(params: URLSearchParams): SearchFilters | null {
  const mode = params.get("mode") || "all";
  if (mode !== "all" && mode !== "sale" && mode !== "rent") return null;
  function range(name: string, integer = false): Range | null {
    function number(key: string) {
      const raw = params.get(key);
      if (raw === null || raw.trim() === "") return null;
      const value = Number(raw);
      return Number.isFinite(value) && value >= 0 && (!integer || Number.isInteger(value) && value <= 50)
        ? value : NaN;
    }
    const min = number(`min_${name}`);
    const max = number(`max_${name}`);
    if (Number.isNaN(min) || Number.isNaN(max) || (min !== null && max !== null && min > max)) return null;
    return { min, max };
  }
  const area = range("area");
  const bedrooms = range("bedrooms", true);
  const price = range("price");
  if (!area || !bedrooms || !price) return null;
  const priceCurrency = currencies.find((code) => code === params.get("price_currency")) || null;
  if (hasRange(price) && (mode === "all" || !priceCurrency)) return null;
  return {
    location: normalized(params.get("location") || ""),
    city: normalized(params.get("city") || ""),
    prefecture: normalized(params.get("prefecture") || ""),
    mode, area, bedrooms, price, priceCurrency,
  };
}

function inRange(value: number | null, range: Range) {
  if (!hasRange(range)) return true;
  return value !== null && Number.isFinite(value)
    && (range.min === null || value >= range.min)
    && (range.max === null || value <= range.max);
}

export function matchesSearch(home: HomeListing, filters: SearchFilters, rates: ExchangeRates | null) {
  const city = normalized(home.city || "");
  const prefecture = normalized(home.prefecture || "");
  if (filters.location && !`${city} ${prefecture}`.includes(filters.location)) return false;
  if (!city.includes(filters.city) || !prefecture.includes(filters.prefecture)) return false;
  if (filters.mode !== "all" && home.mode !== filters.mode && home.mode !== "both") return false;
  if (!inRange(home.building_size_m2, filters.area) || !inRange(home.bedrooms ?? null, filters.bedrooms)) return false;
  if (!hasRange(filters.price)) return true;
  const amount = filters.mode === "sale" ? home.sale_price_amount : home.monthly_rent_amount;
  const source = filters.mode === "sale" ? home.sale_price_currency : home.monthly_rent_currency;
  if (amount === null || !source || !filters.priceCurrency) return false;
  let value = Number(amount);
  if (source !== filters.priceCurrency) {
    if (!rates) return false;
    value = value / rates.rates[source] * rates.rates[filters.priceCurrency];
    const scale = filters.priceCurrency === "JPY" ? 1 : 100;
    value = Math.round(value * scale) / scale;
  }
  return inRange(value, filters.price);
}

export const favoriteSorts = [
  "default", "sale_asc", "sale_desc", "rent_asc", "rent_desc",
  "bedrooms_asc", "bedrooms_desc", "area_asc", "area_desc", "prefecture_asc", "prefecture_desc",
] as const;
export type FavoriteSort = (typeof favoriteSorts)[number];

export function sortFavorites(homes: HomeListing[], sort: FavoriteSort, rates: ExchangeRates | null, locale: string): HomeListing[] | null {
  if (sort === "default") return homes;
  const [field, direction] = sort.split("_");
  const price = field === "sale" || field === "rent";
  const values = homes.map((home) => {
    if (price) {
      const amount = field === "sale" ? home.sale_price_amount : home.monthly_rent_amount;
      const currency = field === "sale" ? home.sale_price_currency : home.monthly_rent_currency;
      return { home, value: amount && currency ? Number(amount) : null, currency };
    }
    return { home, value: field === "bedrooms" ? home.bedrooms : field === "area" ? home.building_size_m2 : home.prefecture?.trim() || null, currency: null };
  });
  const currenciesUsed = new Set(values.filter((item) => item.value !== null).map((item) => item.currency));
  if (price && currenciesUsed.size > 1 && (!rates || [...currenciesUsed].some((code) => !code || !(rates.rates[code] > 0)))) return null;
  const multiplier = direction === "asc" ? 1 : -1;
  return values.sort((a, b) => {
    if (a.value === null || b.value === null) return a.value === b.value ? 0 : a.value === null ? 1 : -1;
    if (typeof a.value === "string" && typeof b.value === "string") return multiplier * a.value.localeCompare(b.value, locale, { sensitivity: "base" });
    if (typeof a.value !== "number" || typeof b.value !== "number") return 0;
    const av = price && currenciesUsed.size > 1 && rates && a.currency ? a.value / rates.rates[a.currency] : a.value;
    const bv = price && currenciesUsed.size > 1 && rates && b.currency ? b.value / rates.rates[b.currency] : b.value;
    return multiplier * (av - bv);
  }).map((item) => item.home);
}
