"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { Header, useLocale } from "../locale";

export default function RecoverPage() {
  const { locale, content, changeLocale } = useLocale();
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState(false);
  const [requestAllowed, setRequestAllowed] = useState(false);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    setRequestAllowed(!window.location.hash);
    if (fragment.get("type") === "recovery") setToken(fragment.get("access_token") || "");
    window.history.replaceState(null, "", window.location.pathname);
    setReady(true);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await api("/api/v1/auth/password", {
        method: "PUT", headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password }),
      });
      setPassword("");
      setToken("");
      setDone(true);
    } catch { setError(true); }
  }

  async function requestRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/api/v1/auth/recover", { method: "POST", body: JSON.stringify({ email }) });
      setMessage(content.recoverySent);
    } catch (error) {
      setMessage(error instanceof ApiError && error.status === 429 ? content.recoveryRateLimit : content.operationError);
    } finally { setBusy(false); }
  }

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.forgot}</h1>
      {done ? <p>{content.passwordSaved} <a className="text-link" href="/login">{content.login}</a></p> :
        ready && !token && requestAllowed ? <form className="review-form login-form" onSubmit={requestRecovery}>
          <p>{content.recoveryRequest}</p>
          <label>{content.email}<input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          {message && <p role="status">{message}</p>}
          <button className="button" type="submit" disabled={busy}>{content.forgot}</button>
        </form> : ready && !token ? <p role="alert">{content.invalidRecovery}</p> :
        token && <form className="review-form login-form" onSubmit={submit}>
          <label>{content.newPassword}<input type="password" minLength={8} required autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          {error && <p role="alert">{content.operationError}</p>}
          <button className="button" type="submit">{content.savePassword}</button>
        </form>}
    </section>
  </main>;
}
