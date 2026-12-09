"use client";

import { Header, useLocale } from "./locale";
import { SearchForm } from "./search-form";

export default function Home() {
  const { locale, content, changeLocale } = useLocale();

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <section className="hero">
      <p className="eyebrow">{content.eyebrow}</p>
      <h1>{content.heading}</h1>
      <p className="hero-copy">{content.introduction}</p>
      <SearchForm content={content} showMap />
    </section>
  </main>;
}
