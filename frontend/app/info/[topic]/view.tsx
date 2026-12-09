"use client";

import { Header, useLocale } from "../../locale";
import { articles, type Topic } from "../content";

export function InfoArticle({ topic }: { topic: Topic }) {
  const { locale, content, changeLocale } = useLocale();
  const article = articles[locale][topic];
  const reviewedDate = { gl: "12 de novembro de 2026", es: "12 de noviembre de 2026", en: "November 12, 2026" }[locale];

  return <main>
    <Header locale={locale} changeLocale={changeLocale} />
    <article className="content-section guide-content">
      <h1 className="page-title">{article.title}</h1>
      <p className="guide-intro">{article.intro}</p>
      {article.sections.map((section) => <section className="guide-section" key={section.title}>
        <h2>{section.title}</h2>
        {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      </section>)}
      {article.sources && <section className="guide-sources">
        <h2>{content.guideSources}</h2>
        <ul>{article.sources.map((source) => <li key={source.url}>
          <a className="text-link" href={source.url} target="_blank" rel="noopener noreferrer">{source.label}</a>
        </li>)}</ul>
        {article.reviewed && <p>{content.guideReviewed}: <time dateTime="2026-11-12">{reviewedDate}</time>.</p>}
        <p className="guide-note">{content.guideNotice}</p>
      </section>}
    </article>
  </main>;
}
