"use client";

import { useEffect, useState } from "react";
import { api, type HomeListing, type ImportedDraft } from "../api";
import { formatPrice } from "../currency";
import { Header, useLocale } from "../locale";
import { useSession } from "../session";

import { EditHome } from "./home-form";


export default function OwnerPage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready } = useSession();
  const token = session?.token || "";
  const [homes, setHomes] = useState<HomeListing[]>([]);
  const [rejected, setRejected] = useState<ImportedDraft[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [view, setView] = useState<"active" | "archived">("active");

  useEffect(() => {
    const update = () => setView(new URLSearchParams(window.location.search).get("view") === "archived" ? "archived" : "active");
    update();
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);

  useEffect(() => {
    setHomes([]); setRejected([]); setEditing(null); setMessage(""); setError(false);
    if (!token || !session?.canManageHomes) return;
    let active = true;
    setLoading(true);
    Promise.all([
      api<HomeListing[]>("/api/v1/owner/listings", { headers: { Authorization: `Bearer ${token}` } }),
      api<ImportedDraft[]>("/api/v1/owner/rejected", { headers: { Authorization: `Bearer ${token}` } }),
    ]).then(([list, discarded]) => {
      if (active) { setHomes(list); setRejected(discarded); }
    }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, session?.canManageHomes]);

  async function change(home: HomeListing, action: "save" | "archive" | "restore" | "delete", values?: object) {
    if (action === "delete" && !window.confirm(content.deleteConfirm)) return;
    setBusy(true); setError(false); setMessage("");
    try {
      const base = `/api/v1/owner/listings/${encodeURIComponent(home.id)}`;
      await api(action === "archive" || action === "restore" ? `${base}/${action}` : base, {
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

  const managed = homes.filter((home) => home.status === (view === "archived" ? "archived" : "published"));
  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <div className="review-heading">
        <div><h1 className="page-title">{view === "archived" ? content.archivedHomes : content.ownerPanel}</h1>
          {session?.canManageHomes && view === "archived" && <p className="review-count">{content.archivedHomes}: {(managed.length + rejected.length).toLocaleString(locale)}</p>}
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
        {error && <p role="alert">{content.operationError}</p>}
        {message && <p role="status">{message}</p>}
        {!loading && !error && !managed.length && (view === "active" || !rejected.length) && <p>{view === "archived" ? content.emptyTrash : content.ownerEmpty}</p>}
        {managed.map((home) => <article className="review-card" key={home.id}>
          {home.images[0] && <img className="owner-photo" src={home.images[0].url} alt="" loading="lazy" />}
          <h2>{home.title}</h2>
          <p>{home.status === "archived" ? content.archived : content.publishedStatus}</p>
          <p>{[home.city, home.prefecture].filter(Boolean).join(", ")}</p>
          {home.sale_price_amount && home.sale_price_currency && <p>{content.salePrice}: {formatPrice(Number(home.sale_price_amount), home.sale_price_currency, locale)}</p>}
          {home.monthly_rent_amount && home.monthly_rent_currency && <p>{content.rentPrice}: {formatPrice(Number(home.monthly_rent_amount), home.monthly_rent_currency, locale)}</p>}
          {editing === home.id
            ? <EditHome home={home} content={content} busy={busy} onSave={(values) => void change(home, "save", values)} onCancel={() => setEditing(null)} />
            : <div className="review-actions">
              <button className="button" type="button" disabled={busy} onClick={() => setEditing(home.id)}>{content.editHome}</button>
              <button className="button" type="button" disabled={busy} onClick={() => void change(home, home.status === "archived" ? "restore" : "archive")}>{home.status === "archived" ? content.republish : content.archive}</button>
              <button className="button" type="button" disabled={busy} onClick={() => void change(home, "delete")}>{content.deleteHome}</button>
            </div>}
        </article>)}
        {view === "archived" && rejected.map((draft) => <article className="review-card" key={draft.import_id}>
          <h3>{draft.title}</h3>
          <div className="review-images">{draft.images.map((image) => <img key={image.position} src={image.url} alt="" loading="lazy" />)}</div>
          <p className="preserve-lines">{draft.caption}</p>
          {draft.source_url && <a className="text-link" href={draft.source_url} target="_blank" rel="noopener noreferrer">{content.caption}</a>}
        </article>)}
      </>)}
    </section>
  </main>;
}
