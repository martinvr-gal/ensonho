"use client";

import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { Header, useLocale } from "../locale";

export default function RegisterPage() {
  const { locale, content, changeLocale } = useLocale();
  const [accountType, setAccountType] = useState("client");
  const [hasInstagram, setHasInstagram] = useState("no");
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (data.get("password") !== data.get("confirm_password")) {
      setMessage(content.passwordMismatch);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ confirmation_required: boolean }>("/api/v1/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: String(data.get("name") || "").trim(),
          surname: String(data.get("surname") || "").trim(),
          username: String(data.get("username") || "").trim(),
          email: String(data.get("email") || "").trim(),
          password: String(data.get("password") || ""),
          phone_number: String(data.get("phone_number") || "").trim() || null,
          account_type: accountType,
          instagram_username: accountType === "owner" && hasInstagram === "yes"
            ? String(data.get("instagram_username") || "").trim() : null,
        }),
      });
      form.reset();
      setDone(true);
      setMessage(result.confirmation_required ? content.registrationSent : content.registrationReady);
    } catch (error) {
      setMessage(error instanceof ApiError && error.status === 429 ? content.recoveryRateLimit : content.registrationError);
    } finally { setBusy(false); }
  }

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.register}</h1>
      {message && <p role={done ? "status" : "alert"}>{message}</p>}
      {done ? <a className="text-link" href="/login">{content.signIn}</a> :
        <form className="review-form login-form" onSubmit={submit}>
          <label>{content.accountType}<select value={accountType} onChange={(event) => setAccountType(event.target.value)}>
            <option value="client">{content.client}</option>
            <option value="owner">{content.owner}</option>
          </select></label>
          <label>{content.firstName}<input name="name" required maxLength={120} autoComplete="given-name" /></label>
          <label>{content.surname}<input name="surname" required maxLength={120} autoComplete="family-name" /></label>
          <label>{content.username}<input name="username" required minLength={3} maxLength={30} pattern="[A-Za-z0-9._-]{3,30}" autoComplete="username" autoCapitalize="none" /></label>
          <label>{content.email}<input name="email" type="email" required maxLength={320} autoComplete="email" /></label>
          <label>{content.phone}<input name="phone_number" type="tel" maxLength={40} autoComplete="tel" /></label>
          <label>{content.password}<input name="password" type="password" required minLength={8} maxLength={1024} autoComplete="new-password" /></label>
          <label>{content.confirmPassword}<input name="confirm_password" type="password" required minLength={8} maxLength={1024} autoComplete="new-password" /></label>
          {accountType === "owner" && <>
            <label>{content.instagramQuestion}<select value={hasInstagram} onChange={(event) => setHasInstagram(event.target.value)}>
              <option value="no">{content.no}</option>
              <option value="yes">{content.yes}</option>
            </select></label>
            {hasInstagram === "yes" && <label>{content.instagramUsername}
              <input name="instagram_username" required maxLength={31} pattern="@?[A-Za-z0-9._]{1,30}" autoCapitalize="none" />
            </label>}
            <p>{content.instagramNote}</p>
          </>}
          <button className="button" type="submit" disabled={busy}>{content.register}</button>
          <a className="text-link" href="/login">{content.signIn}</a>
        </form>}
    </section>
  </main>;
}
