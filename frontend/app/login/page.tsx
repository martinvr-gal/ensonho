"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api } from "../api";
import { Header, useLocale } from "../locale";
import { useSession } from "../session";

export default function LoginPage() {
  const { locale, content, changeLocale } = useLocale();
  const { signIn } = useSession();
  const router = useRouter();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.hash.slice(1)).get("type") === "signup") {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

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
      const user = await api<{ name: string | null; email: string | null }>("/api/v1/auth/me", {
        headers: { Authorization: `Bearer ${result.access_token}` },
      });
      form.reset();
      signIn(result.access_token, user);
      router.push("/");
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.signIn}</h1>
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
