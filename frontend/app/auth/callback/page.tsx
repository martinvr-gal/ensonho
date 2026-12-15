"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../api";
import { clearGoogleSignIn, finishGoogleSignIn } from "../../google-auth";
import { Header, useLocale } from "../../locale";
import { useSession, type User } from "../../session";
import { useBlockingLoading } from "../../loading-overlay";

export default function AuthCallback() {
  const { locale, content, changeLocale } = useLocale();
  const { signIn } = useSession();
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState(false);
  useBlockingLoading(!error);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const providerError = params.has("error") || new URLSearchParams(window.location.hash.slice(1)).has("error");
    window.history.replaceState(null, "", window.location.pathname);
    if (!code || providerError) { clearGoogleSignIn(); setError(true); return; }
    async function complete(authCode: string) {
      try {
        const { token, next } = await finishGoogleSignIn(authCode);
        const user = await api<User>("/api/v1/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        });
        signIn(token, user);
        if (new URL(next, window.location.origin).pathname === window.location.pathname) {
          window.location.replace(next);
        } else {
          router.replace(next);
        }
      } catch { setError(true); }
    }
    void complete(code);
  }, [router, signIn]);

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      {error ? <p role="alert">{content.googleError} <a className="text-link" href="/login">{content.signIn}</a></p>
        : <p role="status">{content.instagramWorking}</p>}
    </section>
  </main>;
}
