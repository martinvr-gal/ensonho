"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { api, type ConversationSummary, type FavoriteAlerts } from "./api";
import { formatPrice } from "./currency";
import { type Locale, supportedLocales } from "./i18n";

export function NotificationBell({ token, conversations, inboxError, alerts, setAlerts, locale }: {
  token: string; conversations: ConversationSummary[]; inboxError: boolean; locale: Locale;
  alerts: FavoriteAlerts | null; setAlerts: Dispatch<SetStateAction<FavoriteAlerts | null>>;
}) {
  const content = supportedLocales[locale];
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const unreadConversations = conversations.filter((conversation) => conversation.unread > 0);
  const unread = unreadConversations.length + (alerts?.unread || 0);
  const notifications = [
    ...unreadConversations.map((conversation) => ({ type: "message" as const, date: conversation.updated_at, conversation })),
    ...(alerts?.items || []).map((alert) => ({ type: "alert" as const, date: alert.created_at, alert })),
  ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  async function change(path: string, method: "POST" | "DELETE", destination?: string) {
    setBusy(true);
    setError(false);
    try {
      await api(path, { method, headers: { Authorization: `Bearer ${token}` } });
      if (destination) {
        window.location.assign(destination);
        return;
      }
      setAlerts(await api<FavoriteAlerts>("/api/v1/favorite-alerts", {
        headers: { Authorization: `Bearer ${token}` },
      }));
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  async function markAllRead() {
    setBusy(true);
    setError(false);
    try {
      await api("/api/v1/notifications/read-all", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      window.dispatchEvent(new Event("ensonho:messages-changed"));
      window.dispatchEvent(new Event("ensonho:notifications-read"));
      if (alerts) setAlerts(await api<FavoriteAlerts>("/api/v1/favorite-alerts", {
        headers: { Authorization: `Bearer ${token}` },
      }));
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  return <div className="notification-menu" ref={container}>
    <button ref={trigger} className="notification-toggle" type="button" aria-label={`${content.notifications}${unread ? ` (${unread})` : ""}`}
      aria-expanded={open} aria-controls="notification-menu" onClick={() => setOpen(!open)}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
      </svg>
      {unread > 0 && <span className="notification-count">{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <div id="notification-menu" className="notification-popup">
      <h2>{content.notifications}</h2>
      {(error || inboxError) && <p role="alert">{content.inboxError}</p>}
      {alerts?.pending_error && <p role="status">{content.exchangeAlertPending}</p>}
      {!notifications.length && <p>{content.noNotifications}</p>}
      {notifications.map((item) => item.type === "message"
        ? <a className="notification-message notification-item--unread" key={`message-${item.conversation.id}`}
          href={`/messages?conversation=${encodeURIComponent(item.conversation.id)}`}>
          <strong>{item.conversation.listing_title}</strong><span>{item.conversation.other_name || content.notSpecified} · {content.unreadMessages}: {item.conversation.unread}</span>
        </a>
        : <div className={`notification-item${item.alert.read_at ? "" : " notification-item--unread"}`} key={`alert-${item.alert.id}`}>
          <button type="button" disabled={busy} className="notification-open" onClick={() => void change(
            `/api/v1/favorite-alerts/${encodeURIComponent(item.alert.id)}/read`, "POST",
            item.alert.kind === "unavailable" ? undefined : `/homes/${encodeURIComponent(item.alert.listing_id)}`,
          )}>
            <strong>{item.alert.listing_title}</strong>
            <span>{item.alert.kind === "sold" ? content.soldAlert : item.alert.kind === "unavailable" ? content.unavailableAlert : content.priceDropAlert}</span>
            {item.alert.kind === "price_drop" && item.alert.previous_amount && item.alert.previous_currency && item.alert.current_amount && item.alert.current_currency &&
              <span>{item.alert.price_kind === "sale_price" ? content.salePrice : content.rentPrice}: {formatPrice(Number(item.alert.previous_amount), item.alert.previous_currency, locale)} → {formatPrice(Number(item.alert.current_amount), item.alert.current_currency, locale)}</span>}
          </button>
          <button type="button" className="notification-delete" disabled={busy} aria-label={`${content.deleteNotification}: ${item.alert.listing_title}`}
            title={content.deleteNotification} onClick={() => void change(`/api/v1/favorite-alerts/${encodeURIComponent(item.alert.id)}`, "DELETE")}>×</button>
        </div>)}
      {unread > 0 && <button className="notification-action" type="button" disabled={busy}
        onClick={() => void markAllRead()}>{content.markAllNotificationsRead}</button>}
    </div>}
  </div>;
}
