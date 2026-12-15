"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type HomeListing } from "../api";
import { currencySymbols, formatPrice, type ExchangeRates } from "../currency";
import { Header, useLocale } from "../locale";
import { hasRange, matchesSearch, parseSearch } from "../search";
import { SearchForm } from "../search-form";
import { useSession } from "../session";
import { useBlockingLoading } from "../loading-overlay";

import { EditHome } from "./home-form";


export default function OwnerPage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready } = useSession();
  const token = session?.token || "";
  const [homes, setHomes] = useState<HomeListing[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<"active" | "archived">("active");
  const [search, setSearch] = useState<string | null>(null);
  const [rates, setRates] = useState<ExchangeRates | null>(null);
  const [ratesError, setRatesError] = useState(false);

  useEffect(() => {
    const update = () => {
      setSearch(window.location.search);
      setView(new URLSearchParams(window.location.search).get("view") === "archived" ? "archived" : "active");
    };
    update();
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);

  useEffect(() => {
    setHomes([]); setEditing(null); setMessage(""); setError(false);
    if (!token || !session?.canManageHomes) { setLoading(false); return; }
    let active = true;
    setLoading(true);
    api<HomeListing[]>("/api/v1/owner/listings", { headers: { Authorization: `Bearer ${token}` } })
    .then((list) => {
      if (active) setHomes(list);
    }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, session?.canManageHomes]);

  async function change(home: HomeListing, action: "save" | "archive" | "restore" | "sold" | "delete", values?: object) {
    if (action === "delete" && !window.confirm(content.deleteConfirm)) return;
    if (action === "sold" && !window.confirm(content.soldConfirm)) return;
    setBusy(true); setError(false); setMessage("");
    try {
      const base = `/api/v1/owner/listings/${encodeURIComponent(home.id)}`;
      await api(action === "archive" || action === "restore" || action === "sold" ? `${base}/${action}` : base, {
        method: action === "save" ? "PUT" : action === "delete" ? "DELETE" : "POST",
        headers: { Authorization: `Bearer ${token}` },
        ...(action === "save" ? { body: JSON.stringify(values) } : {}),
      });
      setEditing(null);
      setMessage(action === "save" ? content.ownerSaved : content.ownerActionDone);
      const list = await api<HomeListing[]>("/api/v1/owner/listings", { headers: { Authorization: `Bearer ${token}` } });
      setHomes(list);
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  const filters = parseSearch(new URLSearchParams(search || ""));
  const activeHomes = homes.filter((home) => home.status === "published" || home.status === "sold");
  const needsRates = view === "active" && !!filters && hasRange(filters.price) && activeHomes.some((home) => {
    const source = filters.mode === "sale" ? home.sale_price_currency : home.monthly_rent_currency;
    const amount = filters.mode === "sale" ? home.sale_price_amount : home.monthly_rent_amount;
    return !!amount && !!source && source !== filters.priceCurrency;
  });
  useEffect(() => {
    if (!needsRates) return;
    let active = true;
    setRatesError(false);
    api<ExchangeRates>("/api/v1/exchange-rates").then((result) => {
      if (active) setRates(result);
    }).catch(() => { if (active) setRatesError(true); });
    return () => { active = false; };
  }, [needsRates]);
  const waitingForRates = needsRates && !rates && !ratesError;
  useBlockingLoading(!ready || loading || busy || waitingForRates);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (editing && !element.open) element.showModal();
    else if (!editing && element.open) element.close();
  }, [editing, session?.canManageHomes]);
  const managed = view === "archived"
    ? homes.filter((home) => home.status === "archived")
    : filters && !waitingForRates ? activeHomes.filter((home) => matchesSearch(home, filters, rates)) : [];
  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <div className="review-heading">
        <div><h1 className="page-title">{view === "archived" ? content.archivedHomes : content.ownerPanel}</h1>
          {session?.canManageHomes && view === "archived" && <p className="review-count">{content.archivedHomes}: {managed.length.toLocaleString(locale)}</p>}
        </div>
        {session?.canManageHomes && <div className="review-actions">
          {view === "active" && <a className="button" href="/owner/new">{content.registerHome}</a>}
          <a className="button trash-button" href={view === "active" ? "/owner?view=archived" : "/owner"}>
            {view === "active" && <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            </svg>}
            {view === "active" ? content.trash : content.ownerPanel}
          </a>
        </div>}
      </div>
      {ready && (!session || !session.canManageHomes ? <p>{content.ownerRequired} {!session && <a className="text-link" href={`/login?next=${encodeURIComponent(`/owner${view === "archived" ? "?view=archived" : ""}`)}`}>{content.signIn}</a>}</p> : <>
        {view === "active" && search !== null && <SearchForm content={content} initialSearch={search} showMap action="/owner#resultados" />}
        <div id="resultados" />
        {view === "active" && !filters && <p role="alert">{content.invalidSearch}</p>}
        {view === "active" && filters && hasRange(filters.price) && filters.priceCurrency && <p>{content.priceFilterApplied} {currencySymbols[filters.priceCurrency]}.</p>}
        {needsRates && ratesError && <p role="alert">{content.priceFilterUnavailable}</p>}
        {waitingForRates && <p role="status">{content.exchangeLoading}</p>}
        {error && !editing && <p role="alert">{content.operationError}</p>}
        {message && <p role="status">{message}</p>}
        {!loading && !error && !waitingForRates && (view === "archived" || filters) && !managed.length && <p>{view === "archived" ? content.emptyTrash : activeHomes.length ? content.noResults : content.ownerEmpty}</p>}
        {managed.map((home) => <article className="review-card" key={home.id}>
          {home.images[0] && <img className="owner-photo" src={home.images[0].url} alt="" loading="lazy" />}
          <h2>{home.title}</h2>
          <p>{home.status === "archived" ? content.archived : home.status === "sold" ? content.soldStatus : content.publishedStatus}</p>
          <p>{[home.city, home.prefecture].filter(Boolean).join(", ")}</p>
          {home.sale_price_amount && home.sale_price_currency && <p>{content.salePrice}: {formatPrice(Number(home.sale_price_amount), home.sale_price_currency, locale)}</p>}
          {home.monthly_rent_amount && home.monthly_rent_currency && <p>{content.rentPrice}: {formatPrice(Number(home.monthly_rent_amount), home.monthly_rent_currency, locale)}</p>}
          <div className="review-actions">
              {home.status === "sold" && <a className="button" href={`/homes/${encodeURIComponent(home.id)}`}>{content.viewHome}</a>}
              {home.status !== "sold" && <button className="button" type="button" disabled={busy} onClick={() => { setError(false); setEditing(home.id); }}>{content.editHome}</button>}
              {home.status !== "sold" && <button className="button" type="button" disabled={busy} onClick={() => void change(home, home.status === "archived" ? "restore" : "archive")}>{home.status === "archived" ? content.republish : content.archive}</button>}
              {home.status === "published" && home.mode !== "rent" && <button className="button" type="button" disabled={busy} onClick={() => void change(home, "sold")}>{content.markSold}</button>}
              <button className="button" type="button" disabled={busy} onClick={() => void change(home, "delete")}>{content.deleteHome}</button>
            </div>
        </article>)}
        <dialog ref={dialog} className="conversation-dialog" aria-label={content.editHome}
          onCancel={(event) => { event.preventDefault(); if (!busy) setEditing(null); }}>
          {homes.filter((home) => home.id === editing).map((home) => <div key={home.id}>
            <div className="conversation-dialog-heading conversation-listing">
              <h2>{content.editHome}: {home.title}</h2>
              <button type="button" className="conversation-dialog-close" aria-label={content.cancel}
                title={content.cancel} disabled={busy} onClick={() => setEditing(null)}>
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 5l14 14M19 5L5 19" /></svg>
              </button>
            </div>
            {error && <p role="alert">{content.operationError}</p>}
            <EditHome home={home} content={content} busy={busy} onSave={(values) => void change(home, "save", values)} onCancel={() => setEditing(null)} />
          </div>)}
        </dialog>
      </>)}
    </section>
  </main>;
}
