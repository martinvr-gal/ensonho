"use client";

import { useEffect, useRef, useState } from "react";
import { api, type HomeListing } from "../api";
import { Header, useLocale } from "../locale";
import { currencySymbols, listingPrice, type ExchangeRates, useCurrency } from "../currency";
import { hasRange, matchesSearch, parsePagination, parseSearch, resolveSearchQuery, type SearchFilters } from "../search";
import { SearchForm } from "../search-form";

export default function HomesPage() {
  const { locale, content, changeLocale } = useLocale();
  const { currency } = useCurrency();
  const [rates, setRates] = useState<ExchangeRates | null>(null);
  const [ratesError, setRatesError] = useState(false);
  const [homes, setHomes] = useState<HomeListing[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<SearchFilters | null>(() => parseSearch(new URLSearchParams()));
  const [searchQuery, setSearchQuery] = useState<string | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  const scrolledToResults = useRef(false);

  useEffect(() => {
    function restoreSearch(remount: boolean) {
      const current = window.location.search;
      const query = resolveSearchQuery(current, sessionStorage.getItem("ensonho-homes-search"));
      if (!current && query) window.history.replaceState(window.history.state, "", `/homes${query}${window.location.hash}`);
      const parsed = parseSearch(new URLSearchParams(query));
      if (current && parsed) sessionStorage.setItem("ensonho-homes-search", current);
      setSearchQuery(query);
      setFilters(parsed);
      if (remount) setFormVersion((version) => version + 1);
    }
    restoreSearch(false);
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) restoreSearch(true);
    }
    window.addEventListener("pageshow", onPageShow);
    let active = true;
    async function load() {
      try {
        const result = await api<HomeListing[]>("/api/v1/listings");
        if (active) { setHomes(result); setError(false); }
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    const timer = setInterval(load, 50 * 60 * 1000);
    return () => { active = false; clearInterval(timer); window.removeEventListener("pageshow", onPageShow); };
  }, []);

  const priceNeedsRates = !!filters && hasRange(filters.price) && homes.some((home) => {
    const source = filters.mode === "sale" ? home.sale_price_currency : home.monthly_rent_currency;
    const amount = filters.mode === "sale" ? home.sale_price_amount : home.monthly_rent_amount;
    return !!amount && !!source && source !== filters.priceCurrency;
  });
  useEffect(() => {
    let active = true;
    async function loadRates() {
      try {
        const result = await api<ExchangeRates>("/api/v1/exchange-rates");
        if (active) { setRates(result); setRatesError(false); }
      } catch {
        if (active) { setRates(null); setRatesError(true); }
      }
    }
    void loadRates();
    const timer = setInterval(loadRates, 60 * 1000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const waitingForPriceRates = priceNeedsRates && !rates && !ratesError;
  useEffect(() => {
    if (searchQuery === null || loading || waitingForPriceRates || scrolledToResults.current) return;
    const params = new URLSearchParams(searchQuery);
    const filtered = ["location", "city", "prefecture", "min_area", "max_area", "min_bedrooms", "max_bedrooms", "min_price", "max_price"]
      .some((key) => params.get(key)?.trim()) || (params.get("mode") && params.get("mode") !== "all");
    if (window.location.hash === "#resultados" || filtered) {
      scrolledToResults.current = true;
      document.getElementById("resultados")?.scrollIntoView({ behavior: "instant" });
    }
  }, [searchQuery, loading, waitingForPriceRates]);
  const filtered = filters && !waitingForPriceRates
    ? homes.filter((home) => matchesSearch(home, filters, rates))
    : [];
  const params = new URLSearchParams(searchQuery || "");
  const { page: requestedPage, pageSize } = parsePagination(params);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const visibleHomes = filtered.slice((page - 1) * pageSize, page * pageSize);
  function pageUrl(targetPage: number, size = pageSize) {
    const query = new URLSearchParams(searchQuery || "");
    query.set("per_page", String(size));
    query.set("page", String(targetPage));
    return `/homes?${query.toString()}`;
  }
  const detailQuery = pageUrl(page).slice("/homes".length);
  const checked = rates && new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(rates.checked_at));

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.homes}</h1>
      {searchQuery !== null && <SearchForm key={`${formVersion}:${searchQuery}`} content={content} initialSearch={searchQuery} showMap />}
      <div id="resultados" />
      {error && <p role="alert">{content.loadError}</p>}
      {!filters && <p role="alert">{content.invalidSearch}</p>}
      {filters && hasRange(filters.price) && filters.priceCurrency && <p>{content.priceFilterApplied} {currencySymbols[filters.priceCurrency]}.</p>}
      {!error && !loading && filters && !waitingForPriceRates && filtered.length === 0 && <p>{homes.length === 0 ? content.noHomes : content.noResults}</p>}
      {priceNeedsRates && ratesError && <p role="alert">{content.priceFilterUnavailable}</p>}
      {rates
        ? <p>{content.ratesChecked} <time dateTime={rates.checked_at}>{checked}</time>.</p>
        : <p role="status">{ratesError ? content.exchangeUnavailable : content.exchangeLoading}</p>}
      {!loading && !error && filters && !waitingForPriceRates && <div className="homes-pagination-size">
        <label>{content.homesPerPage}
          <select value={pageSize} onChange={(event) => {
            const size = Number(event.target.value);
            if (size === 5 || size === 10 || size === 20) window.location.assign(pageUrl(1, size));
          }}>
            {[5, 10, 20].map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      </div>}
      <div className="cards">
        {visibleHomes.map((home) => <article className="card" key={home.id}>
          <a className="card-link" href={`/homes/${encodeURIComponent(home.id)}${detailQuery}`}>
          <span className="card-photo">
            {home.images.length > 0
              ? <img src={home.images[0].url} alt="" loading="lazy" />
              : <span>{content.noPhoto}</span>}
          </span>
          <div className="card-body">
            <p className="card-mode">{home.mode === "sale" ? content.buy : home.mode === "rent" ? content.rent : content.allOffers}</p>
            <div className="card-prices">
              {home.mode !== "rent" && <p>{content.salePrice}: {listingPrice(home.sale_price_amount, home.sale_price_currency, currency, locale, rates, content) ?? content.notSpecified}</p>}
              {home.mode !== "sale" && <p>{content.rentPrice}: {listingPrice(home.monthly_rent_amount, home.monthly_rent_currency, currency, locale, rates, content) ?? content.notSpecified}</p>}
            </div>
            <h2>{home.title}</h2>
            <p className="card-location">{[home.city, home.prefecture].filter(Boolean).join(", ") || content.notSpecified}</p>
            <p className="card-seller">{content.seller}: {home.seller_name || content.notSpecified}</p>
            <div className="card-features">
              <span>{content.bedrooms}: {home.bedrooms != null ? home.bedrooms.toLocaleString(locale) : content.notSpecified}</span>
              <span>{content.bathrooms}: {home.bathrooms != null ? home.bathrooms.toLocaleString(locale) : content.notSpecified}</span>
              <span>{content.buildingSize}: {home.building_size_m2 != null ? home.building_size_m2.toLocaleString(locale) : content.notSpecified}</span>
            </div>
          </div>
          </a>
        </article>)}
      </div>
      {!loading && !error && filters && !waitingForPriceRates && filtered.length > 0 && <nav className="homes-pagination" aria-label={content.paginationLabel}>
        {page > 1 ? <a className="button" href={pageUrl(page - 1)}>{content.previous}</a> : <button className="button" type="button" disabled>{content.previous}</button>}
        <span>{content.page} {page.toLocaleString(locale)} / {totalPages.toLocaleString(locale)}</span>
        {page < totalPages ? <a className="button" href={pageUrl(page + 1)}>{content.next}</a> : <button className="button" type="button" disabled>{content.next}</button>}
      </nav>}
    </section>
  </main>;
}
