"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, ApiError, type HomeListing } from "../../api";
import { listingPrice, type ExchangeRates, useCurrency } from "../../currency";
import { Header, useLocale } from "../../locale";
import { useSession } from "../../session";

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
  const router = useRouter();
  const { session, ready } = useSession();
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

  useEffect(() => {
    setBackUrl(`/homes${window.location.search}`);
    let active = true;
    async function load() {
      try {
        const result = await api<HomeListing>(`/api/v1/listings/${encodeURIComponent(id)}`);
        if (active) { setHome(result); setError(null); }
      } catch (reason) {
        if (active) { setHome(null); setError(reason instanceof ApiError && reason.status === 404 ? "missing" : "load"); }
      }
    }
    void load();
    const timer = setInterval(load, 50 * 60 * 1000);
    return () => { active = false; clearInterval(timer); };
  }, [id]);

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

  const checked = rates && new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(rates.checked_at));
  const price = (amount: string | null, original: HomeListing["sale_price_currency"]) =>
    listingPrice(amount, original, currency, locale, rates, content) ?? content.notSpecified;

  async function contact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    const body = String(new FormData(event.currentTarget).get("body") || "").trim();
    if (!body) return;
    setContactBusy(true);
    setContactError(false);
    try {
      const conversation = await api<{ id: string }>("/api/v1/conversations", {
        method: "POST", headers: { Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ listing_id: id, body }),
      });
      router.push(`/messages?conversation=${encodeURIComponent(conversation.id)}`);
    } catch { setContactError(true); }
    finally { setContactBusy(false); }
  }

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section listing-detail">
      <a className="text-link" href={backUrl}>{content.backToHomes}</a>
      {error && <p role="alert">{error === "missing" ? content.listingNotFound : content.loadError}</p>}
      {home && <>
        <h1 className="page-title">{home.title}</h1>
        <div className="listing-carousel">
          {home.images.length > 0
            ? <img src={home.images[Math.min(photo, home.images.length - 1)].url} alt={`${content.photoNumber} ${Math.min(photo, home.images.length - 1) + 1} — ${home.title}`} />
            : <div className="listing-no-photo">{content.noPhoto}</div>}
          {home.images.length > 1 && <div className="carousel-controls">
            <button type="button" className="button" onClick={() => setPhoto((photo - 1 + home.images.length) % home.images.length)}>{content.previous}</button>
            <span aria-live="polite">{Math.min(photo, home.images.length - 1) + 1} / {home.images.length}</span>
            <button type="button" className="button" onClick={() => setPhoto((photo + 1) % home.images.length)}>{content.next}</button>
          </div>}
        </div>
        <p className="card-mode">{home.mode === "sale" ? content.buy : home.mode === "rent" ? content.rent : content.allOffers}</p>
        <div className="listing-prices">
          {home.mode !== "rent" && <p><strong>{content.salePrice}: {price(home.sale_price_amount, home.sale_price_currency)}</strong>{rates && checked && home.sale_price_amount && <RateInfo rates={rates} checked={checked} labels={content} />}</p>}
          {home.mode !== "sale" && <p><strong>{content.rentPrice}: {price(home.monthly_rent_amount, home.monthly_rent_currency)}</strong>{rates && checked && home.monthly_rent_amount && <RateInfo rates={rates} checked={checked} labels={content} />}</p>}
          {!rates && <p role="status">{ratesError ? content.exchangeUnavailable : content.exchangeLoading}</p>}
        </div>
        <dl className="listing-facts">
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
        {home.description && <section><h2>{content.description}</h2><p className="preserve-lines">{home.description}</p></section>}
        <section className="listing-contact">
          <h2>{content.contactSeller}</h2>
          {!home.seller_name ? <p>{content.contactUnavailable}</p> : ready && (!session
            ? <p>{content.contactSignIn} <a className="text-link" href={`/login?next=${encodeURIComponent(`/homes/${id}${backUrl.slice("/homes".length)}`)}`}>{content.signIn}</a></p>
            : <form className="review-form" onSubmit={contact}>
              <p>{content.emailNotAvailable}</p>
              <label>{content.messageLabel}<textarea name="body" required maxLength={5000} /></label>
              {contactError && <p role="alert">{content.contactError}</p>}
              <button className="button" type="submit" disabled={contactBusy}>{content.sendMessage}</button>
            </form>)}
        </section>
      </>}
    </section>
  </main>;
}
