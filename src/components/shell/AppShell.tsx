"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { motion } from "motion/react";
import { useSession } from "@/components/providers";
import { UpdateNotice } from "@/components/shell/AppUpdate";
import { IconCards, IconGallery, IconHolder, IconPlus, IconSettings, Logo } from "@/components/icons";

const TABS = [
  { href: "/holder", label: "Holder", icon: IconHolder },
  { href: "/cards", label: "My Cards", short: "Cards", icon: IconCards },
  { href: "/gallery", label: "Gallery", icon: IconGallery },
  { href: "/settings", label: "Settings", icon: IconSettings },
] as const;

export function ShellFallback() {
  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pt-28 sm:px-8">
      <div className="skeleton h-9 w-56" />
      <div className="skeleton mt-4 h-5 w-80 max-w-full" />
      <div className="skeleton mt-10 h-[360px] w-full" />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useSession();

  useEffect(() => {
    if (user === null) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [user, pathname, router]);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="btn btn-primary btn-sm sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[300]">Skip to content</a>

      {/* Desktop: floating glass navigation */}
      <header className="no-print pointer-events-none fixed inset-x-0 top-0 z-50 hidden justify-center px-6 pt-4 md:flex">
        <nav aria-label="Primary" className="glass pointer-events-auto flex h-[58px] w-full max-w-[1180px] items-center gap-2 rounded-full pl-5 pr-2.5">
          <Link href="/holder" className="mr-1 flex flex-none items-center gap-2.5 rounded-full py-1 pr-2 lg:mr-4" aria-label="Pocket Cards, go to holder">
            <Logo />
            {/* tablets in portrait: the bar is too narrow for the wordmark and four labelled tabs */}
            <span className="hidden whitespace-nowrap text-[15.5px] font-semibold tracking-tight lg:inline">Pocket Cards</span>
          </Link>
          <ul className="flex items-center gap-0.5">
            {TABS.map((t) => {
              const active = isActive(t.href);
              return (
                <li key={t.href}>
                  <Link href={t.href} aria-current={active ? "page" : undefined} className={`relative flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-[14px] font-medium transition-colors lg:px-4 ${active ? "text-[var(--text-1)]" : "text-[var(--text-2)] hover:text-[var(--text-1)]"}`}>
                    {active && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full border border-white/10 bg-white/10" style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)" }} transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
                    <t.icon size={18} className="relative" />
                    <span className="relative">{t.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="ml-auto flex items-center gap-2.5">
            <Link href="/cards/new" className="btn btn-primary btn-sm flex-none"><IconPlus />New Card</Link>
            {user && (
              <Link href="/settings" aria-label={`Account: ${user.name}`} className="grid size-10 flex-none place-items-center rounded-full border border-white/12 bg-white/8 text-[13px] font-semibold text-[var(--color-champagne)]">
                {user.name.trim().slice(0, 1).toUpperCase()}
              </Link>
            )}
          </div>
        </nav>
      </header>

      {/* Mobile: slim top bar */}
      <header className="no-print flex items-center justify-between px-5 pb-1 md:hidden" style={{ paddingTop: "calc(env(safe-area-inset-top) + 14px)" }}>
        <Link href="/holder" className="flex min-h-11 items-center gap-2" aria-label="Pocket Cards, go to holder">
          <Logo size={24} />
          <span className="text-[15px] font-semibold tracking-tight">Pocket Cards</span>
        </Link>
        <Link href="/cards/new" className="btn btn-primary btn-sm"><IconPlus />New</Link>
      </header>

      <main id="main" className="mx-auto w-full max-w-[1180px] flex-1 px-5 pt-5 sm:px-8 md:pt-[104px]" style={{ paddingBottom: "calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 40px)" }}>
        {!user && <div className="pt-6"><div className="skeleton h-9 w-56" /><div className="skeleton mt-4 h-5 w-80 max-w-full" /><div className="skeleton mt-10 h-[360px] w-full" /></div>}
        {/* only the main lists: not over a form in progress, and Settings has its own row */}
        {user && <UpdateNotice show={pathname !== "/settings" && TABS.some((t) => t.href === pathname)} />}
        {/* children always render so the route can be prefetched; they stay hidden until the session is known */}
        <div hidden={!user}>{children}</div>
      </main>

      {/* Mobile: bottom tab bar */}
      <nav aria-label="Primary" className="tabbar no-print fixed inset-x-0 bottom-0 z-50 px-3 md:hidden" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 10px)" }}>
        <ul className="glass mx-auto flex h-[62px] max-w-[440px] items-stretch rounded-[26px] px-1.5">
          {TABS.map((t) => {
            const active = isActive(t.href);
            return (
              <li key={t.href} className="flex-1">
                <Link href={t.href} aria-current={active ? "page" : undefined} className={`relative flex h-full flex-col items-center justify-center gap-[3px] rounded-[20px] text-[11px] font-semibold tracking-wide transition-colors ${active ? "text-[var(--color-champagne)]" : "text-[var(--text-3)]"}`}>
                  {active && <motion.span layoutId="tab-pill" className="absolute inset-x-1 inset-y-1.5 rounded-[18px] bg-white/8" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
                  <t.icon size={22} className="relative" />
                  <span className="relative">{"short" in t ? t.short : t.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
