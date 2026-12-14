"use client";

import { useEffect, useState } from "react";
import { api } from "../api";
import type { useLocale } from "../locale";

export type DefaultKey = "contact" | "process" | "visit" | "details" | "interest";
export type Template = { id: string; title: string; body: string; default_key: DefaultKey | null; enabled: boolean };
type Content = ReturnType<typeof useLocale>["content"];

export function defaultTemplates(content: Content, saved: Template[]): Template[] {
  const defaults: { key: DefaultKey; title: string; body: string }[] = [
    { key: "contact", title: content.templateContactTitle, body: content.templateContactBody },
    { key: "process", title: content.templateProcessTitle, body: content.templateProcessBody },
    { key: "visit", title: content.templateVisitTitle, body: content.templateVisitBody },
    { key: "details", title: content.templateDetailsTitle, body: content.templateDetailsBody },
    { key: "interest", title: content.templateInterestTitle, body: content.templateInterestBody },
  ];
  return defaults.map(({ key, title, body }) =>
    saved.find((item) => item.default_key === key) || { id: `default:${key}`, default_key: key, title, body, enabled: true }
  );
}

export function Templates({ token, insert, content }: {
  token: string; insert: (body: string) => void; content: ReturnType<typeof useLocale>["content"];
}) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [disabledDefaults, setDisabledDefaults] = useState<DefaultKey[]>([]);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([
      api<Template[]>("/api/v1/message-templates", { headers }),
      api<DefaultKey[]>("/api/v1/message-templates/defaults/disabled", { headers }),
    ])
      .then(([result, disabled]) => { if (active) { setTemplates(result); setDisabledDefaults(disabled); setError(false); setLoaded(true); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [token, reload]);

  return <details className="message-templates">
    <summary>{content.templatesTitle}</summary>
    <p>{content.templatesHelp}</p>
    {loaded && <div className="template-buttons">
      {defaultTemplates(content, templates).filter((item) => item.default_key && !disabledDefaults.includes(item.default_key)).map((item) => <button key={item.default_key} className="button button-small" type="button" onClick={() => insert(item.body)}>{item.title}</button>)}
      {templates.filter((item) => !item.default_key && item.enabled).map((item) => <button key={item.id} className="button button-small" type="button" onClick={() => insert(item.body)}>{item.title}</button>)}
    </div>}
    {error && <><p role="alert">{content.templateError}</p>
      <button className="button button-small" type="button" onClick={() => { setError(false); setReload((value) => value + 1); }}>{content.retry}</button></>}
  </details>;
}
