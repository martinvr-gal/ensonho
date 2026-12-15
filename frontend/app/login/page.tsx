"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api } from "../api";
import { Header, useLocale } from "../locale";
import { useSession, type User } from "../session";
import { beginGoogleSignIn, safeNext } from "../google-auth";
import { beginLoading } from "../loading-state";

export default function LoginPage() {
  const { locale, content, changeLocale } = useLocale();
  const { signIn } = useSession();
  const router = useRouter();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleError, setGoogleError] = useState(false);
  const endLoading = useRef<(() => void) | null>(null);

  useEffect(() => () => { endLoading.current?.(); }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.hash.slice(1)).get("type") === "signup") {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(false);
    endLoading.current = beginLoading();
    try {
      const result = await api<{ access_token: string }>("/api/v1/auth/login", {
        method: "POST", body: JSON.stringify({ email: data.get("email"), password: data.get("password") }),
      });
      const user = await api<User>("/api/v1/auth/me", {
        headers: { Authorization: `Bearer ${result.access_token}` },
      });
      form.reset();
      signIn(result.access_token, user);
      const next = new URLSearchParams(window.location.search).get("next");
      const destination = safeNext(next);
      if (new URL(destination, window.location.origin).pathname === window.location.pathname) {
        window.location.assign(destination);
      } else {
        router.push(destination);
      }
    } catch {
      endLoading.current?.();
      endLoading.current = null;
      setError(true);
      setBusy(false);
    }
  }

  async function googleSignIn() {
    setBusy(true);
    setGoogleError(false);
    endLoading.current = beginLoading();
    try { await beginGoogleSignIn(new URLSearchParams(window.location.search).get("next")); }
    catch {
      endLoading.current?.();
      endLoading.current = null;
      setGoogleError(true);
      setBusy(false);
    }
  }

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.signIn}</h1>
      <h2 className="quick-sign-in-title">{content.quickSignIn}</h2>
      <button className="google-sign-in" type="button" onClick={() => void googleSignIn()} disabled={busy}>
        <img className="google-sign-in-icon" src="/google-g.png" alt="" width="20" height="20" />
        <span>{content.googleSignIn}</span>
      </button>
      <p className="google-sign-in-note">{content.googleNewAccount}</p>
      {googleError && <p role="alert">{content.googleError}</p>}
      <div className="login-divider" aria-hidden="true"><span>{content.signInOr}</span></div>
      <form className="review-form login-form" onSubmit={submit}>
        <label>{content.emailOrUsername}<input name="email" type="text" required autoComplete="username" autoCapitalize="none" /></label>
        <label>{content.password}<input name="password" type="password" required autoComplete="current-password" /></label>
        {error && <p role="alert">{content.loginError}</p>}
        <button className="button" type="submit" disabled={busy}>{content.signIn}</button>
        <a className="text-link" href="/recover">{content.forgot}</a>
        <a className="text-link" href="/register">{content.register}</a>
      </form>
    </section>
  </main>;
}
