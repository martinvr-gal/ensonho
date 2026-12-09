import { notFound } from "next/navigation";
import { articles, topics, type Topic } from "../content";
import { InfoArticle } from "./view";

export const dynamicParams = false;

export function generateStaticParams() {
  return topics.map((topic) => ({ topic }));
}

export async function generateMetadata({ params }: { params: Promise<{ topic: string }> }) {
  const { topic } = await params;
  if (!topics.includes(topic as Topic)) return {};
  return { title: `${articles.gl[topic as Topic].title} | Ensoño Xapón` };
}

export default async function InfoPage({ params }: { params: Promise<{ topic: string }> }) {
  const { topic } = await params;
  if (!topics.includes(topic as Topic)) notFound();
  return <InfoArticle topic={topic as Topic} />;
}
