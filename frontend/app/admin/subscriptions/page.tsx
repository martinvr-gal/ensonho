"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../../api";
import { Header, useLocale } from "../../locale";
import { useAdminSession } from "../../session";
import { useBlockingLoading } from "../../loading-overlay";

type Plan = "free" | "benzaiten" | "daikokuten";
type Settings = { plan: Plan; extra_agents: number; extra_mega_promotions: number };
type Advertiser = Settings & { id: string; name: string; username: string | null };

export default function SubscriptionsPage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready } = useAdminSession();
  const [advertisers, setAdvertisers] = useState<Advertiser[]>([]);
  const [plans, setPlans] = useState<Record<string, Settings>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useBlockingLoading(!ready || loading || busy);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (selectedId && !element.open) element.showModal();
    else if (!selectedId && element.open) element.close();
  }, [selectedId, session]);

  useEffect(() => {
    if (!session?.token) { setAdvertisers([]); setLoading(false); return; }
    let active = true;
    setLoading(true);
    setError(false);
    api<Advertiser[]>("/api/v1/admin/advertiser-subscriptions", {
      headers: { Authorization: `Bearer ${session.token}` },
    }).then((items) => {
      if (active) {
        setAdvertisers(items);
        setPlans(Object.fromEntries(items.map((item) => [item.id, {
          plan: item.plan, extra_agents: item.extra_agents, extra_mega_promotions: item.extra_mega_promotions,
        }])));
      }
    }).catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session?.token, reload]);

  async function save(item: Advertiser) {
    setBusy(true); setError(false); setSaved(false);
    try {
      const settings = plans[item.id];
      await api(`/api/v1/admin/advertiser-subscriptions/${encodeURIComponent(item.id)}`, {
        method: "PUT", headers: { Authorization: `Bearer ${session?.token}` }, body: JSON.stringify(settings),
      });
      setAdvertisers((current) => current.map((entry) => entry.id === item.id ? { ...entry, ...settings } : entry));
      setSaved(true);
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  function close() {
    const item = advertisers.find((entry) => entry.id === selectedId);
    if (item) setPlans((current) => ({ ...current, [item.id]: {
      plan: item.plan, extra_agents: item.extra_agents, extra_mega_promotions: item.extra_mega_promotions,
    } }));
    setError(false);
    setSaved(false);
    setSelectedId(null);
  }

  const item = advertisers.find((entry) => entry.id === selectedId);

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.subscriptionsTitle}</h1>
      {ready && !session && <p>{content.adminRequired} <a className="text-link" href="/login?next=%2Fadmin%2Fsubscriptions">{content.signIn}</a></p>}
      {session && <>
        {error && !item && <p role="alert">{content.subscriptionError} <button type="button" className="text-button" onClick={() => setReload((value) => value + 1)}>{content.retry}</button></p>}
        <ul className="template-list">
          {advertisers.map((item) => <li key={item.id}>
            <button type="button" className="button" onClick={() => { setError(false); setSaved(false); setSelectedId(item.id); }}>{item.username || item.name}</button>
          </li>)}
        </ul>
        <dialog ref={dialog} className="conversation-dialog" aria-label={content.subscriptionsTitle}
          onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
          {item && <div>
            <div className="conversation-dialog-heading conversation-listing">
              <h2>{item.username || item.name}</h2>
              <button type="button" className="conversation-dialog-close" aria-label={content.cancel}
                title={content.cancel} disabled={busy} onClick={close}>
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 5l14 14M19 5L5 19" /></svg>
              </button>
            </div>
            {error && <p role="alert">{content.subscriptionError}</p>}
            {saved && <p role="status">{content.subscriptionSaved}</p>}
            <ul className="template-list"><li>
            <label>{content.subscriptionPlan}{" "}
              <select value={plans[item.id]?.plan || item.plan} disabled={busy} onChange={(event) => {
                const plan = event.target.value;
                if (plan === "free" || plan === "benzaiten" || plan === "daikokuten") {
                  setPlans((current) => ({ ...current, [item.id]: {
                    plan,
                    extra_agents: plan === "free" ? 0 : plan === "benzaiten" ? Math.min(current[item.id].extra_agents, 5) : current[item.id].extra_agents,
                    extra_mega_promotions: plan === "free" ? 0 : current[item.id].extra_mega_promotions,
                  } }));
                }
              }}>
                <option value="free">{content.subscriptionFree}</option>
                <option value="benzaiten">Benzaiten</option>
                <option value="daikokuten">Daikokuten</option>
              </select>
            </label>
            {plans[item.id]?.plan !== "free" && <>
              <label>{content.subscriptionExtraAgents}{" "}
                <input type="number" min="0" max={plans[item.id]?.plan === "benzaiten" ? 5 : undefined} step="1"
                  value={plans[item.id]?.extra_agents ?? 0} disabled={busy}
                  onChange={(event) => setPlans((current) => ({ ...current, [item.id]: {
                    ...current[item.id], extra_agents: event.target.valueAsNumber,
                  } }))} />
              </label>
              <label>{content.subscriptionExtraMega}{" "}
                <input type="number" min="0" step="1" value={plans[item.id]?.extra_mega_promotions ?? 0} disabled={busy}
                  onChange={(event) => setPlans((current) => ({ ...current, [item.id]: {
                    ...current[item.id], extra_mega_promotions: event.target.valueAsNumber,
                  } }))} />
              </label>
            </>}
            <button type="button" className="button button-small" disabled={busy || !plans[item.id] ||
              !Number.isSafeInteger(plans[item.id].extra_agents) || plans[item.id].extra_agents < 0 ||
              (plans[item.id].plan === "benzaiten" && plans[item.id].extra_agents > 5) ||
              !Number.isSafeInteger(plans[item.id].extra_mega_promotions) || plans[item.id].extra_mega_promotions < 0 ||
              (plans[item.id].plan === item.plan && plans[item.id].extra_agents === item.extra_agents && plans[item.id].extra_mega_promotions === item.extra_mega_promotions)}
              onClick={() => void save(item)}>{content.subscriptionSave}</button>
            </li></ul>
          </div>}
        </dialog>
      </>}
    </section>
  </main>;
}
