"use client";

import { useEffect, useRef, useState } from "react";
import { api, type FavoriteAlerts, type HomeListing } from "../api";
import { Header, useLocale } from "../locale";
import { currencySymbols, listingPrice, type ExchangeRates, useCurrency } from "../currency";
import { PriceReduction } from "../price-reduction";
import { favoriteSorts, hasRange, matchesSearch, parsePagination, parseSearch, resolveSearchQuery, sortFavorites, type SearchFilters } from "../search";
import { SearchForm } from "../search-form";
import { FavoriteButton, useFavorites } from "../favorites";
import { useSession } from "../session";
import { useBlockingLoading } from "../loading-overlay";

export default function HomesPage() {
  const { locale, content, changeLocale } = useLocale();
  const { currency } = useCurrency();
  const { session, ready } = useSession();
  const favorites = useFavorites();
  const [rates, setRates] = useState<ExchangeRates | null>(null);
  const [ratesError, setRatesError] = useState(false);
  const [homes, setHomes] = useState<HomeListing[]>([]);
  const [alerts, setAlerts] = useState<FavoriteAlerts | null>(null);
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
      if (current && parsed && !new URLSearchParams(current).has("favorites")) sessionStorage.setItem("ensonho-homes-search", current);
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

  const favoritesOnly = new URLSearchParams(searchQuery || "").get("favorites") === "1";
  const priceNeedsRates = !favoritesOnly && !!filters && hasRange(filters.price) && homes.some((home) => {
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
  const filtered = (favoritesOnly || filters) && !waitingForPriceRates
    ? homes.filter((home) => favoritesOnly ? favorites.ids.includes(home.id) : !!filters && matchesSearch(home, filters, rates))
    : [];
  const params = new URLSearchParams(searchQuery || "");
  const sort = favoriteSorts.find((value) => value === params.get("sort")) || "default";
  const sorted = favoritesOnly ? sortFavorites(filtered, sort, rates, locale) : filtered;
  useBlockingLoading(searchQuery === null || loading || waitingForPriceRates ||
    (favoritesOnly && (!ready || (!!session?.canFavorite && !favorites.loaded && !favorites.error) || (!sorted && !ratesError))));
  const { page: requestedPage, pageSize } = parsePagination(params);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const visibleHomes = (sorted || []).slice((page - 1) * pageSize, page * pageSize);
  function pageUrl(targetPage: number, size = pageSize) {
    const query = new URLSearchParams(searchQuery || "");
    query.set("per_page", String(size));
    query.set("page", String(targetPage));
    return `/homes?${query.toString()}`;
  }
  const detailQuery = pageUrl(page).slice("/homes".length);
  const checked = rates && new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(rates.checked_at));

  return <main>
    <Header locale={locale} changeLocale={changeLocale} onAlertsChange={setAlerts} />
    <section className="content-section">
      <h1 className="page-title">{favoritesOnly ? content.myFavorites : content.homes}</h1>
      {searchQuery !== null && !favoritesOnly && <SearchForm key={`${formVersion}:${searchQuery}`} content={content} initialSearch={searchQuery} showMap />}
      <div id="resultados" />
      {error && <p role="alert">{content.loadError}</p>}
      {!favoritesOnly && !filters && <p role="alert">{content.invalidSearch}</p>}
      {!favoritesOnly && filters && hasRange(filters.price) && filters.priceCurrency && <p>{content.priceFilterApplied} {currencySymbols[filters.priceCurrency]}.</p>}
      {favoritesOnly && ready && !session?.canFavorite && <p>{content.favoritesSignIn} {!session && <a className="text-link" href="/login?next=%2Fhomes%3Ffavorites%3D1">{content.signIn}</a>}</p>}
      {favorites.error && <p role="alert">{content.favoritesError} <button type="button" className="text-button" onClick={favorites.retry}>{content.retry}</button></p>}
      {!error && !loading && (favoritesOnly || filters) && !waitingForPriceRates && filtered.length === 0 && (!favoritesOnly || favorites.loaded) && <p>{favoritesOnly ? content.favoritesEmpty : homes.length === 0 ? content.noHomes : content.noResults}</p>}
      {priceNeedsRates && ratesError && <p role="alert">{content.priceFilterUnavailable}</p>}
      {favoritesOnly && !sorted && <p role={ratesError ? "alert" : "status"}>{ratesError ? content.favoriteSortRatesError : content.exchangeLoading}</p>}
      {rates
        ? <p>{content.ratesChecked} <time dateTime={rates.checked_at}>{checked}</time>.</p>
        : <p role="status">{ratesError ? content.exchangeUnavailable : content.exchangeLoading}</p>}
      {!loading && !error && (favoritesOnly || filters) && !waitingForPriceRates && <div className="homes-pagination-size">
        {favoritesOnly && <label>{content.sortFavorites}
          <select value={sort} onChange={(event) => {
            const query = new URLSearchParams(searchQuery || "");
            query.set("sort", event.target.value);
            query.set("page", "1");
            window.dispatchEvent(new Event("ensonho:navigation-start"));
            window.location.assign(`/homes?${query.toString()}`);
          }}>
            {favoriteSorts.map((value) => <option key={value} value={value}>{content.favoriteSortOptions[value]}</option>)}
          </select>
        </label>}
        <label>{content.homesPerPage}
          <select value={pageSize} onChange={(event) => {
            const size = Number(event.target.value);
            if (size === 5 || size === 10 || size === 20) {
              window.dispatchEvent(new Event("ensonho:navigation-start"));
              window.location.assign(pageUrl(1, size));
            }
          }}>
            {[5, 10, 20].map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      </div>}
      <div className="cards">
        {visibleHomes.map((home) => <article className={`card${session?.canFavorite && favorites.loaded ? " card--favoritable" : ""}${favoritesOnly && alerts?.unread_listing_ids.includes(home.id) ? " card--unread" : ""}`} key={home.id}>
          <a className="card-link" href={`/homes/${encodeURIComponent(home.id)}${detailQuery}`}>
          <span className="card-photo">
            {home.images.length > 0
              ? <img src={home.images[0].url} alt="" loading="lazy" />
              : <span>{content.noPhoto}</span>}
          </span>
          <div className="card-body">
            <p className="card-mode">{home.mode === "sale" ? content.buy : home.mode === "rent" ? content.rent : content.allOffers}</p>
            {home.status === "sold" && <p className="sold-status">{content.soldStatus}</p>}
            <div className="card-prices">
              {home.mode !== "rent" && <p>{content.salePrice}: {listingPrice(home.sale_price_amount, home.sale_price_currency, currency, locale, rates, content) ?? content.notSpecified} <PriceReduction amount={home.sale_price_amount} currency={home.sale_price_currency} originalAmount={home.original_sale_price_amount} originalCurrency={home.original_sale_price_currency} rates={rates} locale={locale} label={content.priceReduction} /></p>}
              {home.mode !== "sale" && <p>{content.rentPrice}: {listingPrice(home.monthly_rent_amount, home.monthly_rent_currency, currency, locale, rates, content) ?? content.notSpecified} <PriceReduction amount={home.monthly_rent_amount} currency={home.monthly_rent_currency} originalAmount={home.original_monthly_rent_amount} originalCurrency={home.original_monthly_rent_currency} rates={rates} locale={locale} label={content.priceReduction} /></p>}
            </div>
            <h2>{home.title}</h2>
            {favoritesOnly && alerts?.unread_reasons.filter((reason) => reason.listing_id === home.id).map((reason) =>
              <p className="conversation-unread-label" key={reason.kind}>{reason.kind === "price_drop" ? content.priceDropAlert : reason.kind === "sold" ? content.soldAlert : content.unavailableAlert}</p>)}
            <p className="card-location">{[home.city, home.prefecture].filter(Boolean).join(", ") || content.notSpecified}</p>
            <p className="card-seller">{content.seller}: {home.seller_name || content.notSpecified}</p>
            <div className="card-features">
              <span>{content.bedrooms}: {home.bedrooms != null ? home.bedrooms.toLocaleString(locale) : content.notSpecified}</span>
              <span>{content.bathrooms}: {home.bathrooms != null ? home.bathrooms.toLocaleString(locale) : content.notSpecified}</span>
              <span>{content.buildingSize}: {home.building_size_m2 != null ? home.building_size_m2.toLocaleString(locale) : content.notSpecified}</span>
            </div>
          </div>
          </a>
          {session?.canFavorite && favorites.loaded && (home.status === "published" || favorites.ids.includes(home.id)) && <FavoriteButton className="card-favorite"
            active={favorites.ids.includes(home.id)} busy={favorites.busy.includes(home.id)}
            addLabel={content.addFavorite} removeLabel={content.removeFavorite} onClick={() => void favorites.toggle(home.id)} />}
        </article>)}
      </div>
      {!loading && !error && (favoritesOnly || filters) && !waitingForPriceRates && filtered.length > 0 && <nav className="homes-pagination" aria-label={content.paginationLabel}>
        {page > 1 ? <a className="button" href={pageUrl(page - 1)}>{content.previous}</a> : <button className="button" type="button" disabled>{content.previous}</button>}
        <span>{content.page} {page.toLocaleString(locale)} / {totalPages.toLocaleString(locale)}</span>
        {page < totalPages ? <a className="button" href={pageUrl(page + 1)}>{content.next}</a> : <button className="button" type="button" disabled>{content.next}</button>}
      </nav>}
    </section>
  </main>;
}
