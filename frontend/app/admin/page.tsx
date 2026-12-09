"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api } from "../api";
import { Header, useLocale } from "../locale";
import { useAdminSession } from "../session";

export default function AdminPage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready, signIn } = useAdminSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(false);
    try {
      const result = await api<{ access_token: string }>("/api/v1/auth/login", {
        method: "POST", body: JSON.stringify({ email: data.get("email"), password: data.get("password") }),
      });
      const user = await api<{ name: string | null; email: string | null }>("/api/v1/admin/me", {
        headers: { Authorization: `Bearer ${result.access_token}` },
      });
      form.reset();
      signIn(result.access_token, user);
      router.push("/candidates");
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  return <main>
    <Header locale={locale} changeLocale={changeLocale} admin />
    <section className="content-section">
      <h1 className="page-title">{content.administration}</h1>
      {ready && (session ? <>
        <p>{content.adminSession}: {session.name}</p>
        <p><a className="button" href="/candidates">{content.review}</a></p>
      </> : <form className="review-form login-form" onSubmit={submit}>
        <h2>{content.adminSignIn}</h2>
        <label>{content.emailOrUsername}<input name="email" type="text" required autoComplete="username" autoCapitalize="none" /></label>
        <label>{content.password}<input name="password" type="password" required autoComplete="current-password" /></label>
        {error && <p role="alert">{content.loginError}</p>}
        <button className="button" type="submit" disabled={busy}>{content.login}</button>
        <a className="text-link" href="/recover">{content.forgot}</a>
      </form>)}
    </section>
  </main>;
}
