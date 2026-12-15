"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { api, ApiError, type HomeListing } from "../../api";
import { formatPrice, selectedPrice, type ExchangeRates, useCurrency } from "../../currency";
import { Header, useLocale } from "../../locale";
import { useSession } from "../../session";
import { encodeListingId } from "../../share-link";
import { PriceReduction } from "../../price-reduction";
import { FavoriteButton, useFavorites } from "../../favorites";
import { useBlockingLoading } from "../../loading-overlay";
import { beginLoading } from "../../loading-state";

function RateInfo({ rates, checked, labels }: {
  rates: ExchangeRates;
  checked: string;
  labels: { ratesChecked: string };
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <span className="rate-info">
    <button type="button" className="rate-info-button" aria-label={labels.ratesChecked}
      aria-describedby={id} aria-expanded={open} onClick={() => setOpen(!open)}
      onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}>i</button>
    <span id={id} role="tooltip" className="rate-tooltip" data-open={open}>
      {labels.ratesChecked} <time dateTime={rates.checked_at}>{checked}</time>.
    </span>
  </span>;
}

export default function HomePage() {
  const { id } = useParams<{ id: string }>();
  const { session, ready } = useSession();
  const favorites = useFavorites();
  const { locale, content, changeLocale } = useLocale();
  const { currency } = useCurrency();
  const [home, setHome] = useState<HomeListing | null>(null);
  const [error, setError] = useState<"missing" | "load" | null>(null);
  const [rates, setRates] = useState<ExchangeRates | null>(null);
  const [ratesError, setRatesError] = useState(false);
  const [photo, setPhoto] = useState(0);
  const [backUrl, setBackUrl] = useState("/homes");
  const [contactBusy, setContactBusy] = useState(false);
  const [contactError, setContactError] = useState(false);
  const [contactSent, setContactSent] = useState(false);
  const [alertReadError, setAlertReadError] = useState(false);
  const [alertReadAttempt, setAlertReadAttempt] = useState(0);
  const [alertReady, setAlertReady] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [shareStatus, setShareStatus] = useState<"copied" | "error" | null>(null);
  const endBackLoading = useRef<(() => void) | null>(null);

  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) { endBackLoading.current?.(); endBackLoading.current = null; }
    }
    window.addEventListener("pageshow", onPageShow);
    return () => { window.removeEventListener("pageshow", onPageShow); endBackLoading.current?.(); };
  }, []);

  useEffect(() => {
    if (!ready) return;
    setBackUrl(`/homes${window.location.search}`);
    setShareUrl("");
    setShareStatus(null);
    let active = true;
    async function load() {
      try {
        const token = session?.token;
        const result = await api<HomeListing>(`/api/v1/listings/${encodeURIComponent(id)}`,
          token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
        if (active) { setHome(result); setError(null); }
      } catch (reason) {
        if (active) { setHome(null); setError(reason instanceof ApiError && reason.status === 404 ? "missing" : "load"); }
      }
    }
    void load();
    const timer = setInterval(load, 50 * 60 * 1000);
    return () => { active = false; clearInterval(timer); };
  }, [id, ready, session?.token]);

  useEffect(() => {
    if (!ready || (!home && !error)) return;
    if (!home || home.id !== id || !session?.canFavorite || new URLSearchParams(window.location.search).get("favorites") !== "1") {
      setAlertReady(true);
      return;
    }
    let active = true;
    setAlertReady(false);
    api(`/api/v1/favorites/${encodeURIComponent(id)}/alerts/read`, {
      method: "POST", headers: { Authorization: `Bearer ${session.token}` },
    }, { background: true }).then(() => {
      if (active) { setAlertReadError(false); window.dispatchEvent(new Event("ensonho:favorite-alerts-changed")); }
    }).catch(() => { if (active) setAlertReadError(true); })
      .finally(() => { if (active) setAlertReady(true); });
    return () => { active = false; };
  }, [home?.id, id, error, ready, session?.token, session?.canFavorite, alertReadAttempt]);

  useBlockingLoading(!ready || (!home && !error) || !alertReady);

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

  const imageCount = home?.images.length || 0;
  useEffect(() => {
    if (imageCount < 2) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      const target = event.target;
      if (target instanceof HTMLElement &&
          (target.isContentEditable || target.closest("input, textarea, select, [role='textbox'], [role='slider']"))) return;
      event.preventDefault();
      const direction = event.key === "ArrowRight" ? 1 : -1;
      setPhoto((current) => (Math.min(current, imageCount - 1) + direction + imageCount) % imageCount);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [imageCount]);

  const checked = rates && new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(rates.checked_at));
  const photoIndex = home && home.images.length ? Math.min(photo, home.images.length - 1) : 0;
  const price = (amount: string | null, original: HomeListing["sale_price_currency"]) =>
    selectedPrice(amount, original, currency, locale, rates) ?? content.notSpecified;
  const publishedPrice = (amount: string | null, original: HomeListing["sale_price_currency"]) =>
    amount && original ? formatPrice(Number(amount), original, locale) : content.notSpecified;
  const showFavorite = !!(session?.canFavorite && favorites.loaded && home &&
    (home.status === "published" || favorites.ids.includes(home.id)));

  async function share() {
    if (!home) return;
    setShareStatus(null);
    let url: string;
    try {
      url = `${window.location.origin}/v/${encodeListingId(home.id)}`;
    } catch {
      setShareStatus("error");
      return;
    }
    if (navigator.share) {
      try {
        await navigator.share({ title: home.title, url });
        return;
      } catch (reason) {
        if (reason instanceof Error && reason.name === "AbortError") return;
      }
    }
    setShareUrl(url);
  }

  async function copyShareUrl() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareStatus("copied");
    } catch {
      setShareStatus("error");
    }
  }

  async function contact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    const form = event.currentTarget;
    const body = String(new FormData(form).get("body") || "").trim();
    if (!body) return;
    setContactBusy(true);
    setContactError(false);
    setContactSent(false);
    try {
      await api<{ id: string }>("/api/v1/conversations", {
        method: "POST", headers: { Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ listing_id: id, body }),
      });
      form.reset();
      setContactSent(true);
      favorites.retry();
      window.dispatchEvent(new Event("ensonho:messages-changed"));
    } catch { setContactError(true); }
    finally { setContactBusy(false); }
  }

  return <main>
    {alertReady && <Header locale={locale} changeLocale={changeLocale} />}
    <section className="content-section listing-detail">
      <button className="button back-button" type="button" onClick={() => {
        const navigation = (window as Window & { navigation?: { canGoBack: boolean } }).navigation;
        const canGoBack = navigation ? navigation.canGoBack : window.history.length > 1 && !!document.referrer;
        endBackLoading.current?.();
        endBackLoading.current = beginLoading();
        if (canGoBack) {
          window.history.back();
        } else {
          window.location.assign("/");
        }
      }}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5m7-7-7 7 7 7" /></svg>
        {content.goBack}
      </button>
      {error && <p role="alert">{error === "missing" ? content.listingNotFound : content.loadError}</p>}
      {alertReadError && <p role="alert">{content.favoriteAlertReadError} <button type="button" className="text-button" onClick={() => setAlertReadAttempt((value) => value + 1)}>{content.retry}</button></p>}
      {home && <>
        <h1 className="page-title">{home.title}</h1>
        <div className="listing-overview">
        <div className="listing-media">
        <div className="listing-carousel">
          {home.images.length > 0
            ? <img src={home.images[photoIndex].url} alt={`${content.photoNumber} ${photoIndex + 1} — ${home.title}`} />
            : <div className="listing-no-photo">{content.noPhoto}</div>}
          {home.images.length > 1 && <>
            <button type="button" className="carousel-icon carousel-previous" aria-label={content.previous} title={content.previous}
              onClick={() => setPhoto((photoIndex - 1 + home.images.length) % home.images.length)}>
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
            </button>
            <button type="button" className="carousel-icon carousel-next" aria-label={content.next} title={content.next}
              onClick={() => setPhoto((photoIndex + 1) % home.images.length)}>
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>
            </button>
            <span className="carousel-progress" aria-live="polite">{photoIndex + 1} / {home.images.length}</span>
          </>}
          <button type="button" className={`carousel-icon carousel-share${showFavorite ? " carousel-share--with-favorite" : ""}`} aria-label={content.shareHome} title={content.shareHome} onClick={() => void share()}>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V3m-4 4 4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg>
          </button>
          {showFavorite && <FavoriteButton className="carousel-favorite"
            active={favorites.ids.includes(home.id)} busy={favorites.busy.includes(home.id)}
            addLabel={content.addFavorite} removeLabel={content.removeFavorite} onClick={() => void favorites.toggle(home.id)} />}
        </div>
        {favorites.error && <p role="alert">{content.favoritesError} <button type="button" className="text-button" onClick={favorites.retry}>{content.retry}</button></p>}
        {(shareUrl || shareStatus) && <div className="listing-share">
          {shareUrl && <div className="listing-share-link">
            <label>{content.shareLink}<input type="text" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} /></label>
            <button type="button" className="button button-small" onClick={() => void copyShareUrl()}>{content.copyLink}</button>
          </div>}
          {shareStatus && <p role={shareStatus === "error" ? "alert" : "status"}>{shareStatus === "error" ? content.shareError : content.linkCopied}</p>}
        </div>}
        </div>
        <div className="listing-summary">
        <p className="card-mode">{home.mode === "sale" ? content.buy : home.mode === "rent" ? content.rent : content.allOffers}</p>
        {home.status === "sold" && <p className="sold-status">{content.soldStatus}</p>}
        <div className="listing-prices">
          {home.mode !== "rent" && <p><strong>{content.salePrice}: {price(home.sale_price_amount, home.sale_price_currency)}</strong> <PriceReduction amount={home.sale_price_amount} currency={home.sale_price_currency} originalAmount={home.original_sale_price_amount} originalCurrency={home.original_sale_price_currency} rates={rates} locale={locale} label={content.priceReduction} />{rates && checked && home.sale_price_amount && <RateInfo rates={rates} checked={checked} labels={content} />}</p>}
          {home.mode !== "sale" && <p><strong>{content.rentPrice}: {price(home.monthly_rent_amount, home.monthly_rent_currency)}</strong> <PriceReduction amount={home.monthly_rent_amount} currency={home.monthly_rent_currency} originalAmount={home.original_monthly_rent_amount} originalCurrency={home.original_monthly_rent_currency} rates={rates} locale={locale} label={content.priceReduction} />{rates && checked && home.monthly_rent_amount && <RateInfo rates={rates} checked={checked} labels={content} />}</p>}
          {!rates && <p role="status">{ratesError ? content.exchangeUnavailable : content.exchangeLoading}</p>}
        </div>
        <dl className="listing-facts">
          {home.mode !== "rent" && <div><dt>{content.publicationPrice}{home.mode === "both" ? ` (${content.salePrice})` : ""}</dt><dd>{publishedPrice(home.sale_price_amount, home.sale_price_currency)}</dd></div>}
          {home.mode !== "sale" && <div><dt>{content.publicationPrice}{home.mode === "both" ? ` (${content.rentPrice})` : ""}</dt><dd>{publishedPrice(home.monthly_rent_amount, home.monthly_rent_currency)}</dd></div>}
          {home.mode !== "rent" && <div><dt>{content.initialPrice}{home.mode === "both" ? ` (${content.salePrice})` : ""}</dt><dd>{publishedPrice(home.original_sale_price_amount, home.original_sale_price_currency)}</dd></div>}
          {home.mode !== "sale" && <div><dt>{content.initialPrice}{home.mode === "both" ? ` (${content.rentPrice})` : ""}</dt><dd>{publishedPrice(home.original_monthly_rent_amount, home.original_monthly_rent_currency)}</dd></div>}
          <div><dt>{content.city}</dt><dd>{home.city || content.notSpecified}</dd></div>
          <div><dt>{content.prefecture}</dt><dd>{home.prefecture || content.notSpecified}</dd></div>
          {home.location && <div><dt>{content.detailedLocation}</dt><dd>{home.location}</dd></div>}
          <div><dt>{content.bedrooms}</dt><dd>{home.bedrooms?.toLocaleString(locale) ?? content.notSpecified}</dd></div>
          <div><dt>{content.bathrooms}</dt><dd>{home.bathrooms?.toLocaleString(locale) ?? content.notSpecified}</dd></div>
          <div><dt>{content.buildingSize}</dt><dd>{home.building_size_m2?.toLocaleString(locale) ?? content.notSpecified}</dd></div>
          {home.land_size_m2 != null && <div><dt>{content.landSize}</dt><dd>{home.land_size_m2.toLocaleString(locale)}</dd></div>}
          {home.construction_year != null && <div><dt>{content.constructionYear}</dt><dd>{home.construction_year}</dd></div>}
          <div><dt>{content.garage}</dt><dd>{home.garage ? content.yes : content.no}</dd></div>
          {home.availability_months != null && <div><dt>{content.availabilityMonths}</dt><dd>{home.availability_months.toLocaleString(locale)}</dd></div>}
          {home.storage_size_m2 != null && <div><dt>{content.storageSize}</dt><dd>{home.storage_size_m2.toLocaleString(locale)}</dd></div>}
          {home.published_at && <div><dt>{content.publishedOn}</dt><dd><time dateTime={home.published_at}>{new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(home.published_at))}</time></dd></div>}
        </dl>
        </div>
        </div>
        {home.description && <section><h2>{content.description}</h2><p className="preserve-lines">{home.description}</p></section>}
        <section className="listing-contact">
          <h2>{content.contactSeller}</h2>
          {home.status !== "published" || !home.seller_name ? <p>{content.contactUnavailable}</p> : ready && (!session
            ? <p>{content.contactSignIn} <a className="text-link" href={`/login?next=${encodeURIComponent(`/homes/${id}${backUrl.slice("/homes".length)}`)}`}>{content.signIn}</a></p>
            : <form className="review-form" onSubmit={contact}>
              <p>{content.emailNotAvailable}</p>
              <label>{content.messageLabel}<textarea name="body" required maxLength={5000} disabled={contactBusy} onChange={() => setContactSent(false)} /></label>
              {contactError && <p role="alert">{content.contactError}</p>}
              {contactSent && <p className="contact-success" role="status">{content.contactSent}</p>}
              <button className="button" type="submit" disabled={contactBusy}>{content.sendMessage}</button>
            </form>)}
        </section>
      </>}
    </section>
  </main>;
}
