"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { Header, useLocale } from "../locale";
import { useSession } from "../session";

type Profile = {
  name: string; surname: string; username: string | null; email: string;
  phone_number: string | null; instagram_username: string | null; can_manage_homes: boolean;
};

export default function ProfilePage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready, signIn } = useSession();
  const token = session?.token || "";
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [profileError, setProfileError] = useState(false);
  const [formVersion, setFormVersion] = useState(0);
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordError, setPasswordError] = useState(false);
  const [busy, setBusy] = useState<"profile" | "password" | null>(null);

  useEffect(() => {
    if (!token) { setProfile(null); return; }
    let active = true;
    setLoadError(false);
    api<Profile>("/api/v1/auth/profile", { headers: { Authorization: `Bearer ${token}` } })
      .then((result) => { if (active) setProfile(result); })
      .catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [token]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy("profile"); setProfileMessage(""); setProfileError(false);
    try {
      const result = await api<Profile>("/api/v1/auth/profile", {
        method: "PUT", headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: data.get("name"), surname: data.get("surname"), username: data.get("username"),
          phone_number: data.get("phone_number"), instagram_username: data.get("instagram_username"),
        }),
      });
      setProfile(result);
      setFormVersion((version) => version + 1);
      signIn(token, { name: result.name, email: result.email, can_manage_homes: result.can_manage_homes,
        can_manage_templates: session?.canManageTemplates, can_favorite: session?.canFavorite });
      setProfileMessage(content.profileSaved);
    } catch (error) {
      setProfileError(true);
      setProfileMessage(error instanceof ApiError && error.status === 409 ? content.usernameTaken : content.profileSaveError);
    } finally { setBusy(null); }
  }

  async function changePassword() {
    if (!profile) return;
    setBusy("password"); setPasswordMessage(""); setPasswordError(false);
    try {
      await api("/api/v1/auth/recover", { method: "POST", body: JSON.stringify({ email: profile.email }) });
      setPasswordMessage(content.recoverySent);
    } catch (error) {
      setPasswordError(true);
      setPasswordMessage(error instanceof ApiError && error.status === 429 ? content.recoveryRateLimit : content.operationError);
    } finally { setBusy(null); }
  }

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.profile}</h1>
      {ready && !session && <p>{content.profileSignIn} <a className="text-link" href="/login?next=%2Fprofile">{content.signIn}</a></p>}
      {session && loadError && <p role="alert">{content.profileLoadError}</p>}
      {session && !profile && !loadError && <p role="status">{content.instagramWorking}</p>}
      {session && profile && <>
        <form key={formVersion} className="review-form login-form" onSubmit={saveProfile}>
          <label>{content.firstName}<input name="name" required maxLength={120} autoComplete="given-name" defaultValue={profile.name} /></label>
          <label>{content.surname}<input name="surname" maxLength={120} autoComplete="family-name" defaultValue={profile.surname} /></label>
          <label>{content.optionalUsername}<input name="username" minLength={3} maxLength={30} pattern="[A-Za-z0-9._-]{3,30}" autoComplete="username" autoCapitalize="none" defaultValue={profile.username || ""} /></label>
          <label>{content.phone}<input name="phone_number" type="tel" maxLength={40} autoComplete="tel" defaultValue={profile.phone_number || ""} /></label>
          {profile.can_manage_homes && <label>{content.profileInstagram}<input name="instagram_username" maxLength={31} pattern="@?[A-Za-z0-9._]{1,30}" autoCapitalize="none" defaultValue={profile.instagram_username || ""} /></label>}
          {profileMessage && <p role={profileError ? "alert" : "status"}>{profileMessage}</p>}
          <button className="button" type="submit" disabled={busy !== null}>{content.save}</button>
        </form>
        <p>{content.profileCurrentEmail}: {profile.email}</p>
        <h2>{content.profilePasswordTitle}</h2>
        <p>{content.profilePasswordHelp}</p>
        {passwordMessage && <p role={passwordError ? "alert" : "status"}>{passwordMessage}</p>}
        <button className="button" type="button" disabled={busy !== null} onClick={() => void changePassword()}>{content.profilePasswordButton}</button>
      </>}
    </section>
  </main>;
}
