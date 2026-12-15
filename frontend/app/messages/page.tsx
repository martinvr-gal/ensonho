"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent, type UIEvent } from "react";
import { api, ApiError, type ConversationDetail, type ConversationStatus, type ConversationSummary, type HistoricalConversationStatus, type HomeListing } from "../api";
import { Header, useLocale } from "../locale";
import { useSession } from "../session";
import { Templates } from "./templates";

function ConversationCard({ item, content, statusLabels, date, open }: {
  item: ConversationSummary; content: ReturnType<typeof useLocale>["content"];
  statusLabels: Record<HistoricalConversationStatus, string>;
  date: (value: string) => string; open: (id: string) => void;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!item.listing_id) return;
    let active = true;
    const listingId = item.listing_id;
    async function fetchPhoto() {
      try {
        const listing = await api<HomeListing>(`/api/v1/listings/${encodeURIComponent(listingId)}`);
        if (active) { setPhoto(listing.images[0]?.url || null); setError(false); }
      } catch (reason) {
        if (active) { setPhoto(null); setError(!(reason instanceof ApiError && reason.status === 404)); }
      } finally { if (active) setLoading(false); }
    }
    setLoading(true); setError(false);
    void fetchPhoto();
    const timer = setInterval(fetchPhoto, 50 * 60 * 1000);
    return () => { active = false; clearInterval(timer); };
  }, [item.listing_id, reload]);

  function onOpen(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(item.id);
  }

  return <article className={`conversation-card${item.unread ? " conversation-card--unread" : ""}`}>
    <a className="conversation-card-link" href={`/messages?conversation=${encodeURIComponent(item.id)}`} onClick={onOpen}>
      <span className="conversation-card-photo">
        {photo ? <img src={photo} alt="" loading="lazy" onError={() => { setPhoto(null); setError(true); }} />
          : <span>{loading ? content.instagramWorking : error ? content.listingPhotoError : content.noPhoto}</span>}
      </span>
      <span className="conversation-card-body">
        <strong className="conversation-card-title">{item.listing_title}</strong>
        <span>{content.conversationWith}: {item.other_name || content.notSpecified}</span>
        <span>{content.conversationUpdated}: <time dateTime={item.updated_at}>{date(item.updated_at)}</time></span>
        {item.status && <span>{content.conversationStatus}: {statusLabels[item.status]}</span>}
        {item.unread > 0 && <span className="conversation-unread-label">{content.unreadMessages}: {item.unread}</span>}
      </span>
    </a>
    {error && <p role="alert" className="conversation-card-error">{content.listingPhotoError} <button type="button" className="text-button" onClick={() => setReload((value) => value + 1)}>{content.retry}</button></p>}
  </article>;
}

export default function MessagesPage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready } = useSession();
  const token = session?.token || "";
  const [selected, setSelected] = useState<string | null>(null);
  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<"message" | "status" | null>(null);
  const [draft, setDraft] = useState("");
  const [readError, setReadError] = useState(false);
  const [olderError, setOlderError] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [listingPhoto, setListingPhoto] = useState<string | null>(null);
  const [listingPhotoError, setListingPhotoError] = useState(false);
  const [listingPhotoLoading, setListingPhotoLoading] = useState(false);
  const [photoReload, setPhotoReload] = useState(0);
  const messageList = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const scrollAdjustment = useRef<{ height: number; top: number } | "bottom" | null>(null);
  const generation = useRef(0);
  const olderPending = useRef(false);
  const reading = useRef(new Set<string>());

  const statusLabels: Record<HistoricalConversationStatus, string> = {
    inquiry: content.statusInquiry, visit: content.statusVisit, negotiation: content.statusNegotiation,
    formal_interest: content.statusFormalInterest, closed: content.statusClosed, sale_failed: content.statusSaleFailed, not_interested: content.statusNotInterested,
  };
  const statusOptions: ConversationStatus[] = ["inquiry", "formal_interest", "negotiation", "closed", "sale_failed"];
  const date = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

  useEffect(() => {
    function syncSelection() {
      setSelected(new URLSearchParams(window.location.search).get("conversation") || "");
    }
    syncSelection();
    window.addEventListener("popstate", syncSelection);
    return () => window.removeEventListener("popstate", syncSelection);
  }, []);

  function selectConversation(id: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("conversation", id);
    else url.searchParams.delete("conversation");
    window.history.replaceState(window.history.state, "", url);
    setDetail(null);
    setDraft("");
    setReadError(false);
    setActionError(null);
    setSelected(id);
  }

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (selected && !element.open) element.showModal();
    else if (!selected && element.open) element.close();
  }, [selected, session]);

  const load = useCallback(async () => {
    if (!token || selected === null) return;
    const request = ++generation.current;
    olderPending.current = false;
    setLoadingOlder(false);
    setOlderError(false);
    setLoading(true);
    setLoadError(false);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [list, conversation] = await Promise.all([
        api<ConversationSummary[]>("/api/v1/conversations", { headers }),
        selected ? api<ConversationDetail>(`/api/v1/conversations/${encodeURIComponent(selected)}`, { headers }) : Promise.resolve(null),
      ]);
      if (request !== generation.current) return;
      setItems(list);
      scrollAdjustment.current = "bottom";
      setDetail(conversation);
      setAwayFromBottom(false);
    } catch { if (request === generation.current) setLoadError(true); }
    finally { if (request === generation.current) setLoading(false); }
  }, [selected, token]);

  useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);

  useEffect(() => {
    window.addEventListener("ensonho:notifications-read", load);
    return () => window.removeEventListener("ensonho:notifications-read", load);
  }, [load]);

  useEffect(() => {
    const listingId = detail?.listing_id;
    setListingPhoto(null);
    setListingPhotoError(false);
    setListingPhotoLoading(!!listingId);
    if (!listingId) return;
    let active = true;
    async function loadPhoto(id: string) {
      try {
        const listing = await api<HomeListing>(`/api/v1/listings/${encodeURIComponent(id)}`);
        if (active) { setListingPhoto(listing.images[0]?.url || null); setListingPhotoError(false); }
      } catch (error) {
        if (active) { setListingPhoto(null); setListingPhotoError(!(error instanceof ApiError && error.status === 404)); }
      } finally { if (active) setListingPhotoLoading(false); }
    }
    void loadPhoto(listingId);
    const timer = setInterval(() => void loadPhoto(listingId), 50 * 60 * 1000);
    return () => { active = false; clearInterval(timer); };
  }, [detail?.listing_id, photoReload]);

  useLayoutEffect(() => {
    const list = messageList.current;
    const adjustment = scrollAdjustment.current;
    if (!list || !adjustment) return;
    list.scrollTop = adjustment === "bottom" ? list.scrollHeight : adjustment.top + list.scrollHeight - adjustment.height;
    scrollAdjustment.current = null;
  }, [detail]);

  async function loadOlder() {
    const list = messageList.current;
    const first = detail?.messages[0];
    if (!list || !detail?.has_more || !first || !selected || olderPending.current) return;
    const request = generation.current;
    olderPending.current = true;
    setLoadingOlder(true);
    setOlderError(false);
    try {
      const page = await api<Pick<ConversationDetail, "messages" | "has_more">>(
        `/api/v1/conversations/${encodeURIComponent(selected)}/messages?before=${encodeURIComponent(first.id)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (request !== generation.current) return;
      scrollAdjustment.current = { height: list.scrollHeight, top: list.scrollTop };
      setDetail((current) => current && current.id === selected ? {
        ...current, messages: [...page.messages, ...current.messages], has_more: page.has_more,
      } : current);
    } catch { if (request === generation.current) setOlderError(true); }
    finally {
      if (request === generation.current) { olderPending.current = false; setLoadingOlder(false); }
    }
  }

  function onMessageScroll(event: UIEvent<HTMLDivElement>) {
    const list = event.currentTarget;
    setAwayFromBottom(list.scrollHeight - list.clientHeight - list.scrollTop > 40);
    if (list.scrollHeight > list.clientHeight && list.scrollTop < 50 && !olderError) void loadOlder();
  }

  useEffect(() => {
    const list = messageList.current;
    if (!token || !selected || !detail || !list) return;
    const request = generation.current;
    const conversationId = selected;
    async function markVisibleRead(ids: string[]) {
      ids.forEach((id) => reading.current.add(id));
      try {
        const headers = { Authorization: `Bearer ${token}` };
        await api(`/api/v1/conversations/${encodeURIComponent(conversationId)}/read`, {
          method: "POST", headers, body: JSON.stringify({ message_ids: ids }),
        }, { background: true });
        const list = await api<ConversationSummary[]>("/api/v1/conversations", { headers });
        if (request !== generation.current) return;
        setDetail((current) => current && current.id === selected ? {
          ...current, messages: current.messages.map((message) =>
            ids.includes(message.id) ? { ...message, read_at: new Date().toISOString() } : message),
        } : current);
        setItems(list);
        setReadError(false);
        window.dispatchEvent(new Event("ensonho:messages-changed"));
      } catch { if (request === generation.current) setReadError(true); }
      finally { ids.forEach((id) => reading.current.delete(id)); }
    }
    const observer = new IntersectionObserver((entries) => {
      const ids = entries.filter((entry) => entry.isIntersecting).map((entry) => entry.target.getAttribute("data-message-id"))
        .filter((id): id is string => !!id && !reading.current.has(id));
      if (ids.length) void markVisibleRead(ids);
    });
    for (const message of detail.messages) {
      if (!message.mine && !message.read_at) {
        const element = document.getElementById(`message-${message.id}`);
        if (element) observer.observe(element);
      }
    }
    return () => { observer.disconnect(); };
  }, [token, selected, detail]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !token || !selected) return;
    setBusy(true); setActionError(null);
    try {
      await api(`/api/v1/conversations/${encodeURIComponent(selected)}/messages`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ body }),
      });
      setDraft("");
    } catch { setActionError("message"); setBusy(false); return; }
    await load();
    setBusy(false);
  }

  async function changeStatus(status: ConversationStatus) {
    if (!token || !selected) return;
    setBusy(true); setActionError(null);
    try {
      await api(`/api/v1/conversations/${encodeURIComponent(selected)}/status`, {
        method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ status }),
      });
    } catch { setActionError("status"); setBusy(false); return; }
    await load();
    setBusy(false);
  }

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.inbox}</h1>
      {ready && !session && <p>{content.inboxSignIn} <a className="text-link" href={`/login?next=${encodeURIComponent(`/messages${selected ? `?conversation=${selected}` : ""}`)}`}>{content.signIn}</a></p>}
      {session && <>
        <p>{content.emailNotAvailable}</p>
        <button className="button button-small" type="button" disabled={loading || busy} onClick={() => void load()}>{content.refreshMessages}</button>
        {loadError && <p role="alert">{content.messagesLoadError}</p>}
        {!loading && !loadError && !items.length && <p>{content.inboxEmpty}</p>}
        <div className="conversation-list" aria-label={content.inbox}>
          {items.map((item) => <ConversationCard key={item.id} item={item} content={content} statusLabels={statusLabels} date={date} open={selectConversation} />)}
        </div>
        <dialog ref={dialog} className="conversation-dialog" aria-label={detail?.id === selected ? detail.listing_title : content.inbox}
          onCancel={(event) => { event.preventDefault(); if (!busy) selectConversation(""); }}>
          <div className="conversation-dialog-heading conversation-listing">
            {detail && detail.id === selected && <>
              {detail.listing_id && <a className="conversation-listing-photo" href={`/homes/${encodeURIComponent(detail.listing_id)}`} aria-label={detail.listing_title}>
                {listingPhoto ? <img src={listingPhoto} alt="" onError={() => { setListingPhoto(null); setListingPhotoError(true); }} />
                  : <span>{listingPhotoLoading ? content.instagramWorking : listingPhotoError ? content.listingPhotoError : content.noPhoto}</span>}
              </a>}
              <h2>{detail.listing_id ? <a className="text-link" href={`/homes/${encodeURIComponent(detail.listing_id)}`}>{detail.listing_title}</a> : detail.listing_title}</h2>
            </>}
            <button type="button" className="conversation-dialog-close" aria-label={content.closeConversation} title={content.closeConversation} disabled={busy} onClick={() => selectConversation("")}>
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <path d="M5 5l14 14M19 5L5 19" />
              </svg>
            </button>
          </div>
          {loading && detail?.id !== selected && <p role="status">{content.instagramWorking}</p>}
          {loadError && <p role="alert">{content.messagesLoadError} <button type="button" className="text-button" onClick={() => void load()}>{content.retry}</button></p>}
          {detail && detail.id === selected && <article className="conversation-detail">
            {listingPhotoError && <p role="alert">{content.listingPhotoError} <button type="button" className="text-button" onClick={() => setPhotoReload((value) => value + 1)}>{content.retry}</button></p>}
            <div className="conversation-meta">
              <p>{content.conversationWith}: {detail.other_name || content.notSpecified}</p>
              <p>{content.publishedOn}: <time dateTime={detail.created_at}>{date(detail.created_at)}</time></p>
              {detail.can_manage_status && detail.status && <label>{content.conversationStatus} <select value={detail.status} disabled={busy} onChange={(event) => void changeStatus(event.target.value as ConversationStatus)}>
                {statusOptions.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
              </select></label>}
            </div>
            {detail.can_manage_status && detail.status_history.length > 0 && <details><summary>{content.statusHistory}</summary>
              <ul>{detail.status_history.map((item, index) => <li key={`${item.created_at}-${index}`}>{statusLabels[item.status]} — {item.mine ? content.statusByYou : content.statusByOther}, <time dateTime={item.created_at}>{date(item.created_at)}</time></li>)}</ul>
            </details>}
            {readError && <p role="alert">{content.messagesReadError}</p>}
            {olderError && <p role="alert">{content.messagesOlderError} <button type="button" className="text-button" onClick={() => void loadOlder()}>{content.retry}</button></p>}
            {loadingOlder && <p role="status">{content.instagramWorking}</p>}
            <div className="message-list-container">
              <div ref={messageList} className="message-list" onScroll={onMessageScroll} tabIndex={0} aria-label={content.inbox}>
                {detail.messages.map((message) => <div id={`message-${message.id}`} data-message-id={message.id} key={message.id} className={`message-item${message.mine ? " message-item--mine" : ""}`}>
                  <strong>{message.mine ? content.statusByYou : detail.other_name || content.statusByOther}</strong>
                  <time dateTime={message.created_at}>{date(message.created_at)}</time>
                  <p className="preserve-lines">{message.body}</p>
                </div>)}
              </div>
              {awayFromBottom && <button type="button" className="button button-small message-scroll-latest" onClick={() => {
                const list = messageList.current;
                if (list) list.scrollTop = list.scrollHeight;
              }}>↓ {content.messagesLatest} ↓</button>}
            </div>
            <form className="review-form" onSubmit={send}>
              <div className="message-compose">
                <label htmlFor="message-body">{content.messageLabel}</label>
                <textarea id="message-body" name="body" rows={1} required maxLength={5000} value={draft} onChange={(event) => setDraft(event.target.value)} />
                <button type="submit" className="button" disabled={busy}>{content.sendMessage}</button>
              </div>
              {detail.can_manage_status && selected && <Templates token={token} content={content} insert={setDraft} />}
              {actionError && <p role="alert">{actionError === "message" ? content.messageSendError : content.statusUpdateError}</p>}
            </form>
          </article>}
        </dialog>
      </>}
    </section>
  </main>;
}
