"use client";

import { useEffect, useRef, useState } from "react";
import { type Locale, supportedLocales } from "./i18n";
import { useAdminSession, useSession } from "./session";
import { currencies, type Currency, useCurrency } from "./currency";
import { api, type ConversationSummary } from "./api";

export function useLocale() {
  const [locale, setLocale] = useState<Locale>("gl");
  useEffect(() => {
    const saved = localStorage.getItem("ensonho-locale");
    if (saved && Object.hasOwn(supportedLocales, saved)) setLocale(saved as Locale);
  }, []);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  function changeLocale(value: Locale) {
    setLocale(value);
    localStorage.setItem("ensonho-locale", value);
  }
  return { locale, content: supportedLocales[locale], changeLocale };
}

export function Header({ locale, changeLocale, admin = false }: {
  locale: Locale;
  changeLocale: (locale: Locale) => void;
  admin?: boolean;
}) {
  const content = supportedLocales[locale];
  const { currency, changeCurrency } = useCurrency();
  const webSession = useSession();
  const adminSession = useAdminSession();
  const { session, ready, signOut } = admin ? adminSession : webSession;
  const [menuOpen, setMenuOpen] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [unread, setUnread] = useState<number | null>(null);
  const [inboxError, setInboxError] = useState(false);
  const [loginUrl, setLoginUrl] = useState("/login");
  const unreadBadge = unread ? (unread > 9 ? "9+" : String(unread)) : "";
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const navigationRef = useRef<HTMLDivElement>(null);
  const navigationButtonRef = useRef<HTMLButtonElement>(null);

  function currentLoginUrl() {
    const { pathname, search, hash } = window.location;
    const next = pathname === "/login" ? new URLSearchParams(search).get("next") : `${pathname}${search}${hash}`;
    return next ? `/login?next=${encodeURIComponent(next)}` : "/login";
  }

  useEffect(() => {
    function updateLoginUrl() { setLoginUrl(currentLoginUrl()); }
    updateLoginUrl();
    window.addEventListener("popstate", updateLoginUrl);
    window.addEventListener("hashchange", updateLoginUrl);
    return () => {
      window.removeEventListener("popstate", updateLoginUrl);
      window.removeEventListener("hashchange", updateLoginUrl);
    };
  }, []);

  useEffect(() => {
    if (admin || !session?.token) {
      setUnread(null);
      setInboxError(false);
      return;
    }
    let active = true;
    const token = session.token;
    async function refresh() {
      try {
        const items = await api<ConversationSummary[]>("/api/v1/conversations", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (active) { setUnread(items.filter((item) => item.unread > 0).length); setInboxError(false); }
      } catch {
        if (active) { setUnread(null); setInboxError(true); }
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("ensonho:messages-changed", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("ensonho:messages-changed", refresh);
    };
  }, [admin, session?.token]);

  useEffect(() => {
    if (!menuOpen) return;
    function outside(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") { setMenuOpen(false); buttonRef.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!navigationOpen) return;
    function outside(event: PointerEvent) {
      if (!navigationRef.current?.contains(event.target as Node)) setNavigationOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") { setNavigationOpen(false); navigationButtonRef.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [navigationOpen]);

  return <header className="site-header">
    <div className="header-brand">
      <div className="navigation-menu" ref={navigationRef}>
        <button ref={navigationButtonRef} className="menu-toggle" type="button" aria-label={content.menu}
          aria-expanded={navigationOpen} aria-controls="navigation-menu"
          onClick={() => setNavigationOpen(!navigationOpen)}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        {navigationOpen && <div id="navigation-menu" className="navigation-menu-popup">
          {admin ? <>
            <a href="/admin">{content.administration}</a>
            <a href="/candidates">{content.review}</a>
            <a href="/candidates?view=rejected">{content.trash}</a>
            <a href="/">{content.backToWebsite}</a>
          </> : <>
            <a href="/">{content.home}</a>
            <a href="/homes">{content.menuHomes}</a>
            <a href="/info/buying">{content.guideBuying}</a>
            <a href="/info/costs">{content.guideCosts}</a>
            <a href="/info/akiya">{content.guideAkiya}</a>
            <a href="/info/living">{content.guideLiving}</a>
            <a href="/info/faq">{content.guideFaq}</a>
            <a href="/info/contact">{content.guideContact}</a>
            <a href="/info/about">{content.guideAbout}</a>
          </>}
        </div>}
      </div>
      <a className="brand" href={admin ? "/admin" : "/"}>
        <span>{content.appName}{admin ? " Admin" : ""}</span>
        <span className="brand-japanese" lang="ja">夢の家</span>
      </a>
    </div>
    <nav aria-label={content.navigationLabel}>
      <label className="language-picker">
        <span className="sr-only">{content.language}</span>
        <select aria-label={content.language} value={locale} onChange={(event) => changeLocale(event.target.value as Locale)}>
          {(Object.keys(supportedLocales) as Locale[]).map((code) =>
            <option key={code} value={code}>{supportedLocales[code].name}</option>
          )}
        </select>
      </label>
      <label className="language-picker">
        <span className="sr-only">{content.currency}</span>
        <select aria-label={content.currency} value={currency} onChange={(event) => changeCurrency(event.target.value as Currency)}>
          {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
        </select>
      </label>
      {ready && (session ? <div className="account-menu" ref={menuRef}>
        <button ref={buttonRef} className="button button-small" type="button" aria-expanded={menuOpen}
          aria-controls="account-menu" onClick={() => setMenuOpen(!menuOpen)}>{session.name}{unreadBadge ? ` (${unreadBadge})` : ""}</button>
        {menuOpen && <div id="account-menu" className="account-menu-popup">
          {!admin && <a href="/profile">{content.profile}</a>}
          {!admin && <a href="/messages" aria-label={unread ? `${content.inbox} — ${content.unreadConversations}: ${unread}` : undefined}>{content.inbox}{unreadBadge ? ` (${unreadBadge})` : ""}</a>}
          {!admin && session.canManageTemplates && <a href="/message-templates">{content.templatesTitle}</a>}
          {!admin && inboxError && <p role="status">{content.inboxError}</p>}
          {!admin && session.canManageHomes && <a href="/owner">{content.ownerPanel}</a>}
          {!admin && session.canManageHomes && <a href="/owner/new">{content.registerHome}</a>}
          <button type="button" onClick={() => { signOut(); window.location.assign("/"); }}>{admin ? content.adminSignOut : content.logout}</button>
        </div>}
      </div> : <a className="button button-small" href={admin ? "/admin" : loginUrl}
        onPointerDown={(event) => { if (!admin) event.currentTarget.href = currentLoginUrl(); }}
        onKeyDown={(event) => { if (!admin) event.currentTarget.href = currentLoginUrl(); }}>{content.signIn}</a>)}
    </nav>
  </header>;
}
