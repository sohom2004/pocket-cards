import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/icons";

/** Shell for the plain-text pages (privacy, terms, account deletion). */
export function LegalPage({ title, updated, children }: { title: string; updated?: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[760px] flex-col px-5 pb-16 pt-5 sm:px-8">
      <header className="flex items-center justify-between">
        <Link href="/" className="flex min-h-11 items-center gap-2.5" aria-label="Pocket Cards home">
          <Logo />
          <span className="text-[15px] font-semibold tracking-tight">Pocket Cards</span>
        </Link>
      </header>
      <main className="mt-10 flex-1">
        <h1 className="text-[32px] font-semibold leading-[1.1] sm:text-[40px]">{title}</h1>
        {updated && <p className="text-3 mt-2 text-[13px]">Last updated {updated}</p>}
        <div className="legal mt-8">{children}</div>
      </main>
      <footer className="text-3 mt-14 flex flex-wrap gap-x-5 gap-y-1 border-t border-white/10 pt-5 text-[13px]">
        <Link className="inline-flex min-h-11 min-w-11 items-center hover:text-[var(--text-1)]" href="/privacy">Privacy</Link>
        <Link className="inline-flex min-h-11 min-w-11 items-center hover:text-[var(--text-1)]" href="/terms">Terms</Link>
        <Link className="inline-flex min-h-11 min-w-11 items-center hover:text-[var(--text-1)]" href="/account/delete">Delete account</Link>
      </footer>
    </div>
  );
}
