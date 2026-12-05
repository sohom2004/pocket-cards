import type { Metadata } from "next";
import { Suspense } from "react";
import { PrintView } from "@/components/print/PrintView";

export const metadata: Metadata = { title: "Print" };

export default function PrintPage() {
  return (
    <Suspense fallback={<main className="mx-auto max-w-[900px] px-6 pt-24"><div className="skeleton h-[420px] rounded-[26px]" /></main>}>
      <PrintView />
    </Suspense>
  );
}
