"use client";

import { useState, type FormEvent } from "react";
import { api, ApiError, type HomeListing, type ImportedDraft } from "../../api";
import { Header, useLocale } from "../../locale";
import { useSession } from "../../session";
import { EditHome } from "../home-form";

const emptyHome: HomeListing = {
  id: "", seller_name: null, status: "draft", title: "", description: "", mode: "sale", city: null, prefecture: null,
  location: null, images: [], sale_price_jpy: null, monthly_rent_jpy: null, sale_price_amount: null,
  sale_price_currency: null, monthly_rent_amount: null, monthly_rent_currency: null, construction_year: null,
  original_sale_price_amount: null, original_sale_price_currency: null,
  original_monthly_rent_amount: null, original_monthly_rent_currency: null,
  building_size_m2: null, bedrooms: null, land_size_m2: null, garage: false, availability_months: null,
  storage_size_m2: null, published_at: null,
};

export default function RegisterHomePage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [done, setDone] = useState(false);
  const [username, setUsername] = useState("");
  const [url, setUrl] = useState("");
  const [source, setSource] = useState<{ username: string; url: string } | null>(null);
  const [draft, setDraft] = useState<ImportedDraft | null>(null);
  const [importError, setImportError] = useState("");
  const [formKey, setFormKey] = useState(0);

  function removeImport() {
    if (!window.confirm(content.instagramReplace)) return;
    setDraft(null); setSource(null); setFormKey((value) => value + 1);
  }

  async function importPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session?.canManageHomes || busy || !window.confirm(content.instagramReplace)) return;
    setBusy(true); setImportError("");
    try {
      const selected = { username: username.trim(), url: url.trim() };
      const result = await api<ImportedDraft>("/api/v1/owner/instagram-preview", {
        method: "POST", headers: { Authorization: `Bearer ${session.token}` }, body: JSON.stringify(selected),
      });
      setDraft(result); setSource(selected); setFormKey((value) => value + 1);
    } catch (error) {
      setImportError(error instanceof ApiError && error.status === 404 ? content.instagramNotFound
        : error instanceof ApiError && error.status === 422 ? content.instagramInvalid : content.instagramFailure);
    } finally { setBusy(false); }
  }

  async function save(values: object, photos: File[]) {
    if (!session?.canManageHomes || busy) return;
    setBusy(true); setError(false);
    const data = new FormData();
    data.append("payload", JSON.stringify(values));
    if (source) data.append("instagram_source", JSON.stringify(source));
    photos.forEach((photo) => data.append("photos", photo));
    try {
      await api<HomeListing>("/api/v1/owner/listings", {
        method: "POST", headers: { Authorization: `Bearer ${session.token}` }, body: data,
      });
      setDone(true);
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  const suggested = draft?.suggested;
  const home: HomeListing = suggested && draft ? {
    ...emptyHome, title: draft.title, description: suggested.description.slice(0, 5000),
    mode: suggested.mode ?? "sale", city: suggested.city, prefecture: suggested.prefecture,
    location: suggested.location, sale_price_amount: suggested.sale_price_amount ?? (!suggested.mode ? suggested.price_amount : null),
    sale_price_currency: suggested.sale_price_currency ?? (!suggested.mode ? suggested.price_currency : null),
    monthly_rent_amount: suggested.monthly_rent_amount, monthly_rent_currency: suggested.monthly_rent_currency,
    construction_year: suggested.construction_year, building_size_m2: suggested.building_size_m2,
    bedrooms: suggested.bedrooms, land_size_m2: suggested.land_size_m2,
  } : emptyHome;

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.registerHome}</h1>
      {ready && (!session || !session.canManageHomes
        ? <p>{content.ownerRequired} {!session && <a className="text-link" href="/login?next=%2Fowner%2Fnew">{content.signIn}</a>}</p>
        : done ? <><p role="status">{content.homeRegistered}</p><a className="text-link" href="/owner">{content.ownerPanel}</a></>
        : <>
          <form className="review-form" onSubmit={importPost}>
            <h2>{content.instagramImport}</h2>
            <p>{content.instagramImportHelp}</p>
            <label>{content.instagramUsername}<input value={username} onChange={(event) => setUsername(event.target.value)} required maxLength={31} disabled={busy} /></label>
            <label>{content.instagramLink}<input type="url" value={url} onChange={(event) => setUrl(event.target.value)} required maxLength={500} disabled={busy} /></label>
            {importError && <p role="alert">{importError}</p>}
            <div className="review-actions"><button className="button" disabled={busy}>{content.instagramImport}</button></div>
          </form>
          {draft && <div>
            <p>{content.instagramReview}</p>
            <p>@{draft.account_username} {draft.source_url && <a className="text-link" href={draft.source_url} target="_blank" rel="noopener noreferrer">{content.instagramLink}</a>}</p>
            <div className="review-images">{draft.images.map((image) => <img key={image.position} src={image.url} alt="" />)}</div>
            <button type="button" className="text-button" disabled={busy} onClick={removeImport}>{content.instagramRemove}</button>
          </div>}
          {busy && <p role="status">{content.instagramWorking}</p>}
          {error && <p role="alert">{content.operationError}</p>}
          <fieldset className="owner-form-fields" disabled={busy}>
            <EditHome key={formKey} home={home} content={content} busy={busy} registering onSave={(values, photos) => void save(values, photos)} onCancel={() => { window.location.href = "/owner"; }} />
          </fieldset>
        </>)}
    </section>
  </main>;
}
