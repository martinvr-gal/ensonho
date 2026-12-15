"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type HomeListing, type ImportedDraft } from "../api";
import { Header, useLocale } from "../locale";
import { type supportedLocales } from "../i18n";
import { useAdminSession } from "../session";
import { currencies, currencySymbols, formatPrice, type Currency } from "../currency";
import { useBlockingLoading } from "../loading-overlay";
import { beginLoading } from "../loading-state";

type Content = (typeof supportedLocales)[keyof typeof supportedLocales];

function ReviewCard({ draft, content, locale, onApprove, onAction, working }: {
  draft: ImportedDraft;
  content: Content;
  locale: string;
  onApprove: (id: string, values: object) => Promise<void>;
  onAction: (action: "defer" | "reject") => void;
  working: boolean;
}) {
  const [mode, setMode] = useState<string>(draft.suggested.mode || "sale");
  const [salePrice, setSalePrice] = useState(
    draft.suggested.sale_price_amount ?? (!draft.suggested.mode ? draft.suggested.price_amount : null) ?? "",
  );
  const [saleCurrency, setSaleCurrency] = useState<Currency>(
    draft.suggested.sale_price_currency ?? (!draft.suggested.mode ? draft.suggested.price_currency : null) ?? "JPY",
  );
  const [rentPrice, setRentPrice] = useState(draft.suggested.monthly_rent_amount ?? "");
  const [rentCurrency, setRentCurrency] = useState<Currency>(draft.suggested.monthly_rent_currency ?? "JPY");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const propertyName = draft.suggested.property_kind === "akiya" ? "Akiya"
    : draft.suggested.property_kind === "apartment" ? content.titleApartment : content.titleHome;
  const area = draft.suggested.building_size_m2;
  const place = draft.suggested.city || draft.suggested.prefecture || content.titleJapan;
  const suggestedTitle = `${propertyName}${area ? ` ${content.titleSize} ${area.toLocaleString(locale)} m²` : ""} ${content.titlePlace} ${place}`.slice(0, 160);

  function changeMode(value: string) {
    if (!draft.suggested.mode && draft.suggested.price_amount) {
      if (value === "sale" && !salePrice) {
        setSalePrice(draft.suggested.price_amount);
        setSaleCurrency(draft.suggested.price_currency || "JPY");
      }
      if (value === "rent" && !rentPrice) {
        setRentPrice(draft.suggested.price_amount);
        setRentCurrency(draft.suggested.price_currency || "JPY");
      }
    }
    setMode(value);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const number = (name: string) => {
      const value = String(data.get(name) || "");
      return value ? Number(value) : null;
    };
    setBusy(true);
    setError(false);
    try {
      await onApprove(draft.import_id, {
        title: String(data.get("title") || "").trim(),
        description: String(data.get("description") || ""),
        mode,
        prefecture: String(data.get("prefecture") || "").trim() || null,
        city: String(data.get("city") || "").trim() || null,
        location: String(data.get("location") || "").trim() || null,
        sale_price_amount: mode !== "rent" && salePrice ? salePrice : null,
        sale_price_currency: mode !== "rent" && salePrice ? saleCurrency : null,
        monthly_rent_amount: mode !== "sale" && rentPrice ? rentPrice : null,
        monthly_rent_currency: mode !== "sale" && rentPrice ? rentCurrency : null,
        construction_year: number("construction_year"),
        building_size_m2: number("building_size_m2"),
        bedrooms: number("bedrooms"),
        land_size_m2: number("land_size_m2"),
      });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <article className="review-card">
    <div className="review-images">
      {draft.images.map((image) => <img key={image.position} src={image.url} alt="" loading="lazy" />)}
    </div>
    <p>{draft.account_username && `@${draft.account_username} `}
      {draft.source_url && <a className="text-link" href={draft.source_url} target="_blank" rel="noopener noreferrer">{content.caption}</a>}
    </p>
    <details><summary>{content.caption}</summary><p className="preserve-lines">{draft.caption}</p></details>
    <p>{content.suggestionsNote}</p>
    <form className="review-form" onSubmit={submit}>
      <label>{content.title}<input name="title" required minLength={3} maxLength={160} defaultValue={suggestedTitle} /></label>
      <label>{content.description}<textarea name="description" maxLength={5000} defaultValue={draft.suggested.description.slice(0, 5000)} /></label>
      <label>{content.mode}<select required value={mode} onChange={(event) => changeMode(event.target.value)}>
        <option value="">{content.selectMode}</option>
        <option value="sale">{content.buy}</option>
        <option value="rent">{content.rent}</option>
        <option value="both">{content.allOffers}</option>
      </select></label>
      <label>{content.prefecture}<input name="prefecture" maxLength={80} defaultValue={draft.suggested.prefecture ?? ""} /></label>
      <label>{content.city}<input name="city" maxLength={120} defaultValue={draft.suggested.city ?? ""} /></label>
      <label>{content.detailedLocation}<input name="location" maxLength={500} defaultValue={draft.suggested.location ?? ""} /></label>
      {(mode === "sale" || mode === "both") && <>
        <label>{content.salePrice}<input name="sale_price_amount" type="number" min={saleCurrency === "JPY" ? "1" : "0.01"} max="9999999999999999" step={saleCurrency === "JPY" ? "1" : "0.01"} value={salePrice} onChange={(event) => setSalePrice(event.target.value)} /></label>
        <label>{content.saleCurrency}<select aria-label={content.saleCurrency} value={saleCurrency} onChange={(event) => setSaleCurrency(event.target.value as Currency)}>{currencies.map((code) => <option key={code} value={code}>{code} ({currencySymbols[code]})</option>)}</select></label>
      </>}
      {(mode === "rent" || mode === "both") && <>
        <label>{content.rentPrice}<input name="monthly_rent_amount" type="number" min={rentCurrency === "JPY" ? "1" : "0.01"} max="9999999999999999" step={rentCurrency === "JPY" ? "1" : "0.01"} value={rentPrice} onChange={(event) => setRentPrice(event.target.value)} /></label>
        <label>{content.rentCurrency}<select aria-label={content.rentCurrency} value={rentCurrency} onChange={(event) => setRentCurrency(event.target.value as Currency)}>{currencies.map((code) => <option key={code} value={code}>{code} ({currencySymbols[code]})</option>)}</select></label>
      </>}
      <label>{content.constructionYear}<input name="construction_year" type="number" min="1800" max="2100" step="1" defaultValue={draft.suggested.construction_year ?? ""} /></label>
      <label>{content.buildingSize}<input name="building_size_m2" type="number" min="0.01" step="any" defaultValue={draft.suggested.building_size_m2 ?? ""} /></label>
      <label>{content.bedrooms}<input name="bedrooms" type="number" min="0" max="50" step="1" defaultValue={draft.suggested.bedrooms ?? ""} /></label>
      <label>{content.landSize}<input name="land_size_m2" type="number" min="0.01" step="any" defaultValue={draft.suggested.land_size_m2 ?? ""} /></label>
      {error && <p role="alert">{content.operationError}</p>}
      <div className="review-actions">
        <button className="button" disabled={busy || working} type="submit">{content.approve}</button>
        <button className="button" disabled={busy || working} type="button" onClick={() => onAction("reject")}>{content.reject}</button>
        <button className="button" disabled={busy || working} type="button" onClick={() => onAction("defer")}>{content.defer}</button>
      </div>
    </form>
  </article>;
}

export default function CandidatesPage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready } = useAdminSession();
  const token = session?.token || "";
  const loadedToken = useRef("");
  const [draft, setDraft] = useState<ImportedDraft | null>(null);
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<"pending_review" | "rejected">("pending_review");
  const [counts, setCounts] = useState<{ pending_review: number; rejected: number } | null>(null);
  const [archived, setArchived] = useState<HomeListing[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useBlockingLoading(busy);

  useEffect(() => {
    if (!token) {
      loadedToken.current = "";
      setDraft(null);
      setView("pending_review");
      setCounts(null);
      setArchived([]);
      setMessage("");
      return;
    }
    if (loadedToken.current === token) return;
    loadedToken.current = token;
    const status = new URLSearchParams(window.location.search).get("view") === "rejected" ? "rejected" : "pending_review";
    setView(status);
    setBusy(true);
    load(token, 0, status)
      .catch(() => setMessage(content.operationError))
      .finally(() => setBusy(false));
  }, [token]);

  async function load(accessToken: string, start: number, status: "pending_review" | "rejected") {
    const fetchPage = (index: number) => api<ImportedDraft[]>(
      `/api/v1/admin/imports?offset=${index}&limit=1&status=${status}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const [firstPage, totals, archivedHomes] = await Promise.all([
      fetchPage(start),
      api<{ pending_review: number; rejected: number }>("/api/v1/admin/imports/counts", {
        headers: { Authorization: `Bearer ${accessToken}` },
      }).catch(() => null),
      status === "rejected" ? api<HomeListing[]>("/api/v1/admin/archived", {
        headers: { Authorization: `Bearer ${accessToken}` },
      }) : Promise.resolve([]),
    ]);
    let result = firstPage;
    if (!result.length && start > 0) {
      start = 0;
      result = await fetchPage(start);
    }
    setDraft(result[0] ?? null);
    setOffset(start);
    setCounts(totals);
    setArchived(archivedHomes);
    return result[0] ?? null;
  }

  async function approve(id: string, values: object) {
    const endLoading = beginLoading();
    setBusy(true);
    try {
      await api(`/api/v1/admin/imports/${id}/approve`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify(values),
      });
      setDraft(null);
      try {
        await load(token, offset, view);
        setMessage(content.published);
      } catch { setMessage(content.operationError); }
    } finally { setBusy(false); endLoading(); }
  }

  async function page(start: number, status = view) {
    setBusy(true);
    setMessage("");
    try {
      await load(token, start, status);
      setView(status);
      window.history.replaceState(null, "", status === "rejected" ? "/candidates?view=rejected" : "/candidates");
    } catch { setMessage(content.operationError); }
    finally { setBusy(false); }
  }

  async function updateCandidate(action: "defer" | "reject" | "restore") {
    if (!draft) return;
    setBusy(true);
    setMessage("");
    try {
      await api(`/api/v1/admin/imports/${draft.import_id}/${action}`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      });
      setDraft(null);
      const next = await load(token, offset, view);
      if (action === "defer" && offset > 0 && next?.import_id === draft.import_id) {
        await load(token, 0, view);
      }
      setMessage(action === "defer" ? content.deferred : action === "reject" ? content.rejected : content.restored);
    } catch { setMessage(content.operationError); }
    finally { setBusy(false); }
  }

  async function restoreArchived(id: string) {
    setBusy(true);
    setMessage("");
    try {
      await api(`/api/v1/admin/archived/${encodeURIComponent(id)}/restore`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      });
      await load(token, offset, view);
      setMessage(content.ownerActionDone);
    } catch { setMessage(content.operationError); }
    finally { setBusy(false); }
  }

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <div className="review-heading">
        <div>
          <h1 className="page-title">{view === "rejected" ? content.discardedHomes : content.review}</h1>
          {session && <p className="review-count">{counts
            ? `${view === "rejected" ? content.discardedCount : content.pendingCount}: ${counts[view].toLocaleString(locale)}`
            : !busy ? content.countUnavailable : null}</p>}
        </div>
        {session && <button className="button trash-button" disabled={busy} type="button"
          onClick={() => page(0, view === "pending_review" ? "rejected" : "pending_review")}>
          {view === "pending_review" && <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          </svg>}
          {view === "pending_review" ? content.trash : content.candidates}
        </button>}
      </div>
      {message && <p role="status">{message}</p>}
      {!ready ? null : !token ? <p>{content.adminRequired} <a className="text-link" href="/login?next=%2Fcandidates">{content.signIn}</a></p> : <>
        {!draft && !busy && (view === "pending_review" || !archived.length) && <p>{view === "pending_review" ? content.emptyImports : content.emptyTrash}</p>}
        {draft && view === "pending_review" && <ReviewCard key={draft.import_id} draft={draft} content={content} locale={locale} onApprove={approve} onAction={updateCandidate} working={busy} />}
        {draft && view === "rejected" && <article className="review-card">
          <div className="review-images">{draft.images.map((image) => <img key={image.position} src={image.url} alt="" loading="lazy" />)}</div>
          <h2>{draft.title}</h2>
          {draft.source_url && <a className="text-link" href={draft.source_url} target="_blank" rel="noopener noreferrer">{content.caption}</a>}
          <p className="preserve-lines">{draft.caption}</p>
        </article>}
        {draft && view === "rejected" && <div className="pagination">
          <button type="button" className="button" disabled={busy} onClick={() => updateCandidate("restore")}>{content.restore}</button>
        </div>}
        {view === "rejected" && archived.length > 0 && <section>
          <h2>{content.archivedHomes}</h2>
          {archived.map((home) => <article className="review-card" key={home.id}>
            <h3>{home.title}</h3>
            <div className="review-images">{home.images.map((image) => <img key={image.position} src={image.url} alt="" loading="lazy" />)}</div>
            <p>{[home.city, home.prefecture].filter(Boolean).join(", ")}</p>
            {home.sale_price_amount && home.sale_price_currency && <p>{content.salePrice}: {formatPrice(Number(home.sale_price_amount), home.sale_price_currency, locale)}</p>}
            {home.monthly_rent_amount && home.monthly_rent_currency && <p>{content.rentPrice}: {formatPrice(Number(home.monthly_rent_amount), home.monthly_rent_currency, locale)}</p>}
            {home.location && <p>{content.detailedLocation}: {home.location}</p>}
            {home.bedrooms != null && <p>{content.bedrooms}: {home.bedrooms.toLocaleString(locale)}</p>}
            {home.building_size_m2 != null && <p>{content.buildingSize}: {home.building_size_m2.toLocaleString(locale)}</p>}
            {home.land_size_m2 != null && <p>{content.landSize}: {home.land_size_m2.toLocaleString(locale)}</p>}
            <p className="preserve-lines">{home.description}</p>
            <button type="button" className="button" disabled={busy} onClick={() => void restoreArchived(home.id)}>{content.republish}</button>
          </article>)}
        </section>}
        <div className="pagination">
          <button type="button" className="button" disabled={busy || offset === 0} onClick={() => page(offset - 1)}>{content.previous}</button>
          <button type="button" className="button" disabled={busy || !draft} onClick={() => page(offset + 1)}>{content.next}</button>
        </div>
      </>}
    </section>
  </main>;
}
