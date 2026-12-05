import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getCardBySlug } from "@/lib/server/queries";
import { PublicCard } from "@/components/public/PublicCard";

export async function generateMetadata({ params }: PageProps<"/c/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const found = await getCardBySlug(slug);
  if (!found) return { title: "Card not found", robots: { index: false } };
  const c = found.card.spec.content;
  const role = [c.title, c.company].filter(Boolean).join(" at ");
  const title = role ? `${c.name} — ${role}` : c.name;
  const description = c.tagline || `${c.name}'s digital business card. Save the contact or add it to your holder.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "profile", url: `/c/${slug}`, siteName: "Pocket Cards", images: c.avatarUrl || c.logoUrl ? [{ url: (c.avatarUrl || c.logoUrl) as string }] : undefined },
    twitter: { card: "summary", title, description },
  };
}

async function CardContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const found = await getCardBySlug(slug);
  if (!found) notFound();
  return <PublicCard card={found.card} owner={found.owner} />;
}

function Fallback() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col items-center justify-center px-6">
      <div className="skeleton w-full rounded-[20px]" style={{ aspectRatio: "1.586" }} />
      <div className="skeleton mt-10 h-7 w-52" />
      <div className="skeleton mt-3 h-5 w-40" />
    </main>
  );
}

export default function PublicCardPage({ params }: PageProps<"/c/[slug]">) {
  return (
    <Suspense fallback={<Fallback />}>
      <CardContent params={params} />
    </Suspense>
  );
}
