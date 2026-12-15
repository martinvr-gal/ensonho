import { notFound, redirect } from "next/navigation";
import { decodeListingId } from "../../share-link";

export default async function ShortListingPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const id = decodeListingId(code);
  if (!id) notFound();
  redirect(`/homes/${id}`);
}
