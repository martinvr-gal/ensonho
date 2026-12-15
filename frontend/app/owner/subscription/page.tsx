"use client";

import { useEffect, useState } from "react";
import { api } from "../../api";
import { Header, useLocale } from "../../locale";
import { useSession } from "../../session";
import { useBlockingLoading } from "../../loading-overlay";

type Subscription = {
  plan: "free" | "benzaiten" | "daikokuten";
  agent_limit: number;
  promotion_limit: number;
  mega_promotion_limit: number;
};

export default function SubscriptionPage() {
  const { locale, content, changeLocale } = useLocale();
  const { session, ready } = useSession();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useBlockingLoading(!ready || loading);

  useEffect(() => {
    if (!session?.token || !session.canManageHomes) { setSubscription(null); setLoading(false); return; }
    let active = true;
    setLoading(true); setError(false);
    api<Subscription>("/api/v1/owner/subscription", {
      headers: { Authorization: `Bearer ${session.token}` },
    }).then((result) => { if (active) setSubscription(result); })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session?.token, session?.canManageHomes, reload]);

  const plan = subscription?.plan === "free" ? content.subscriptionFree
    : subscription?.plan === "benzaiten" ? "Benzaiten" : "Daikokuten";
  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="content-section">
      <h1 className="page-title">{content.mySubscription}</h1>
      {ready && (!session || !session.canManageHomes) && <p>{content.ownerRequired} {!session && <a className="text-link" href="/login?next=%2Fowner%2Fsubscription">{content.signIn}</a>}</p>}
      {error && <p role="alert">{content.subscriptionError} <button type="button" className="text-button" onClick={() => setReload((value) => value + 1)}>{content.retry}</button></p>}
      {subscription && <>
        <p>{content.subscriptionPlan}: <strong>{plan}</strong></p>
        <dl className="listing-facts">
          <div><dt>{content.subscriptionAgents}</dt><dd>{subscription.agent_limit.toLocaleString(locale)}</dd></div>
          <div><dt>{content.subscriptionPromotions}</dt><dd>{subscription.promotion_limit.toLocaleString(locale)}</dd></div>
          <div><dt>{content.subscriptionMegaPromotions}</dt><dd>{subscription.mega_promotion_limit.toLocaleString(locale)}</dd></div>
        </dl>
        <p>{content.subscriptionInfo}</p>
      </>}
    </section>
  </main>;
}
