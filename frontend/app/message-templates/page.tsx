"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { Header, useLocale } from "../locale";
import { useSession } from "../session";
import { defaultTemplates, type DefaultKey, type Template } from "../messages/templates";

export default function MessageTemplatesPage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready } = useSession();
  const token = session?.token || "";
  const [templates, setTemplates] = useState<Template[]>([]);
  const [disabledDefaults, setDisabledDefaults] = useState<DefaultKey[]>([]);
  const [editing, setEditing] = useState<Template | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [canCustomize, setCanCustomize] = useState(false);
  const [reload, setReload] = useState(0);
  const base = "/api/v1/message-templates";

  useEffect(() => {
    if (!token || !session?.canManageTemplates) return;
    let active = true;
    setLoaded(false); setError(false);
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([
      api<Template[]>(base, { headers }),
      api<DefaultKey[]>(`${base}/defaults/disabled`, { headers }),
      api<{ can_customize: boolean }>(`${base}/capabilities`, { headers }),
    ])
      .then(([result, disabled, capabilities]) => { if (active) { setTemplates(result); setDisabledDefaults(disabled); setCanCustomize(capabilities.can_customize); setLoaded(true); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [token, session?.canManageTemplates, reload]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setError(false);
    try {
      const path = editing?.default_key ? `${base}/defaults/${editing.default_key}`
        : editing ? `${base}/${encodeURIComponent(editing.id)}` : base;
      const item = await api<Template>(path, {
        method: editing ? "PUT" : "POST", headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title: data.get("title"), body: data.get("body") }),
      });
      setTemplates((current) => [...current.filter((entry) => entry.id !== item.id), item]);
      setEditing(null); setFormOpen(false); setFormKey((version) => version + 1);
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  async function toggleDefault(key: DefaultKey) {
    const enabled = disabledDefaults.includes(key);
    setBusy(true); setError(false);
    try {
      await api(`${base}/defaults/${key}/visibility`, {
        method: "PUT", headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ enabled }),
      });
      setDisabledDefaults((current) => enabled ? current.filter((entry) => entry !== key) : [...current, key]);
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  async function togglePersonal(item: Template) {
    setBusy(true); setError(false);
    try {
      const updated = await api<Template>(`${base}/${encodeURIComponent(item.id)}/visibility`, {
        method: "PUT", headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ enabled: !item.enabled }),
      });
      setTemplates((current) => current.map((entry) => entry.id === updated.id ? updated : entry));
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  async function remove(item: Template) {
    if (!window.confirm(content.templateDeleteConfirm)) return;
    setBusy(true); setError(false);
    try {
      await api(`${base}/${encodeURIComponent(item.id)}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
      setTemplates((current) => current.filter((entry) => entry.id !== item.id));
      if (editing?.id === item.id) { setEditing(null); setFormOpen(false); setFormKey((version) => version + 1); }
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.templatesTitle}</h1>
      {ready && !session && <p>{content.templateSignIn} <a className="text-link" href="/login?next=%2Fmessage-templates">{content.signIn}</a></p>}
      {session && !session.canManageTemplates && <p>{content.templateOwnerRequired}</p>}
      {session?.canManageTemplates && <>
        <p>{canCustomize ? content.templateManagementHelp : content.templateFreeHelp}</p>
        {error && <p role="alert">{content.templateError}</p>}
        {!loaded && error && <button className="button button-small" type="button" onClick={() => setReload((value) => value + 1)}>{content.refreshMessages}</button>}
        {!loaded && !error && <p role="status">{content.instagramWorking}</p>}
        {loaded && <>
          <h2>{content.templateDefaults}</h2>
          <ul className="template-list">{defaultTemplates(content, templates).map((item) => <li key={item.default_key}>
            <strong>{item.default_key && disabledDefaults.includes(item.default_key) ? <><s>{item.title}</s><span className="sr-only"> — {content.templateDisabled}</span></> : item.title}</strong>
            {canCustomize && <button type="button" className="text-button" disabled={busy} onClick={() => { setEditing(item); setFormOpen(true); setFormKey((version) => version + 1); }}>{content.templateEdit}</button>}
            {item.default_key && <button type="button" className="text-button" disabled={busy}
              onClick={() => item.default_key && void toggleDefault(item.default_key)}>
              {disabledDefaults.includes(item.default_key) ? content.templateEnable : content.templateDisable}
            </button>}
          </li>)}</ul>
          {canCustomize && <><h2>{content.templatePersonal}</h2>
          <ul className="template-list">{templates.filter((item) => !item.default_key).map((item) => <li key={item.id}>
            <strong>{!item.enabled ? <><s>{item.title}</s><span className="sr-only"> — {content.templateDisabled}</span></> : item.title}</strong>
            <button type="button" className="text-button" disabled={busy} onClick={() => { setEditing(item); setFormOpen(true); setFormKey((version) => version + 1); }}>{content.templateEdit}</button>
            <button type="button" className="text-button" disabled={busy} onClick={() => void togglePersonal(item)}>
              {item.enabled ? content.templateDisable : content.templateEnable}
            </button>
            <button type="button" className="text-button" disabled={busy} onClick={() => void remove(item)}>{content.templateDelete}</button>
          </li>)}</ul>
          {!formOpen && <button type="button" className="button button-small" disabled={busy} onClick={() => { setEditing(null); setFormOpen(true); setFormKey((version) => version + 1); }}>{content.templateAdd}</button>}
          </>}
          {formOpen && <form key={formKey} className="review-form" onSubmit={save}>
            <label>{content.templateName}<input name="title" required maxLength={100} defaultValue={editing?.title || ""} /></label>
            <label>{content.templateBody}<textarea name="body" required maxLength={5000} defaultValue={editing?.body || ""} /></label>
            <button className="button button-small" type="submit" disabled={busy}>{editing ? content.save : content.templateCreate}</button>
            <button className="text-button" type="button" disabled={busy} onClick={() => { setEditing(null); setFormOpen(false); }}>{content.cancel}</button>
          </form>}
        </>}
      </>}
    </section>
  </main>;
}
