"use client";

import { Header, useLocale } from "../locale";
import { useAdminSession } from "../session";

export default function AdminPage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready } = useAdminSession();

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.administration}</h1>
      {ready && (session ? <>
        <p>{content.adminSession}: {session.name}</p>
        <p><a className="button" href="/candidates">{content.review}</a></p>
        <p><a className="button" href="/candidates?view=rejected">{content.trash}</a></p>
        <p><a className="button" href="/admin/subscriptions">{content.subscriptionsTitle}</a></p>
      </> : <p>{content.adminRequired} <a className="text-link" href="/login?next=%2Fadmin">{content.signIn}</a></p>)}
    </section>
  </main>;
}
