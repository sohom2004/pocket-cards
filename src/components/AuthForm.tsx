"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { useSession } from "@/components/providers";
import { Field, Spinner } from "@/components/ui";
import { Logo } from "@/components/icons";
import { Card3D } from "@/components/card/Card3D";
import { CardRenderer } from "@/components/card/CardRenderer";
import { HERO_SPECS } from "@/components/landing/hero-specs";

/** Only same-site paths. Rejects "//evil.com" and "/\evil.com" (browsers read a backslash as a slash). */
const BACKSLASH = 92;
const safeNext = (n: string | null) =>
  n && n[0] === "/" && n[1] !== "/" && n.charCodeAt(1) !== BACKSLASH && !/[\u0000-\u001f]/.test(n) ? n : "/holder";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { setUser } = useSession();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signup = mode === "signup";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (signup && password.length < 8) return setError("Use at least 8 characters for your password.");
    setBusy(true);
    try {
      const user = signup ? await api.auth.signup({ name: name.trim(), email: email.trim(), password }) : await api.auth.login({ email: email.trim(), password });
      setUser(user);
      // Full navigation: drops the client router cache and any page state from a previous account.
      window.location.assign(next);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const other = `${signup ? "/login" : "/signup"}${next !== "/holder" ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[1080px] items-center gap-12 px-5 py-10 sm:px-8 lg:grid-cols-[1fr_420px]">
      <div className="hidden lg:block">
        <div className="mx-auto max-w-[440px]">
          <Card3D spec={HERO_SPECS[signup ? 1 : 0]} />
        </div>
        <p className="text-2 mx-auto mt-12 max-w-[36ch] text-center text-[15px] leading-relaxed">{signup ? "One card that moves, shares with a tap, and never runs out." : "Everyone you've met, in one holder."}</p>
      </div>
      <div className="mx-auto w-full max-w-[420px]">
        {/* The app opens on this screen when signed out: show what it is for (tall phones only). */}
        {!signup && (
          <div aria-hidden className="native-only mx-auto mb-7 hidden w-[60%] max-w-[230px] lg:!hidden [@media(min-height:760px)]:block" style={{ transform: "rotate(-3deg)" }}>
            <CardRenderer spec={HERO_SPECS[0]} still />
          </div>
        )}
        <Link href="/" className="mb-5 inline-flex min-h-11 items-center gap-2.5" aria-label="Pocket Cards home">
          <Logo size={30} />
          <span className="text-[17px] font-semibold tracking-tight">Pocket Cards</span>
        </Link>
        <h1 className="text-[32px] font-semibold leading-tight">{signup ? "Create your account" : "Welcome back"}</h1>
        <p className="text-2 mt-2 text-[15.5px]">{signup ? "Design your first card in a couple of minutes." : "Sign in to open your holder."}</p>
        <form onSubmit={submit} className="glass mt-7 flex flex-col gap-4 rounded-[26px] p-5 sm:p-6" noValidate>
          {signup && (
            <Field label="Full name">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required placeholder="Avery Laurent" />
            </Field>
          )}
          <Field label="Email">
            <input className="input" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required placeholder="you@company.com" />
          </Field>
          <Field
            label="Password"
            hint={signup ? "At least 8 characters." : <Link href="/forgot" className="inline-flex min-h-11 items-center font-medium text-[var(--color-champagne)] hover:underline">Forgot password?</Link>}
          >
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={signup ? "new-password" : "current-password"} required minLength={signup ? 8 : undefined} />
          </Field>
          {error && <p role="alert" className="rounded-xl border px-3.5 py-2.5 text-[13.5px]" style={{ color: "var(--color-oxblood-soft)", background: "rgba(125,58,61,0.2)", borderColor: "rgba(211,161,156,0.22)" }}>{error}</p>}
          <button type="submit" className="btn btn-primary btn-lg btn-block mt-1" disabled={busy || !email || !password || (signup && !name.trim())}>
            {busy && <Spinner />}
            {signup ? "Create Account" : "Sign In"}
          </button>
        </form>
        {signup && (
          <p className="text-3 mt-4 text-center text-[12.5px] leading-relaxed">
            By creating an account you agree to the <Link href="/terms" className="-my-3.5 inline-block py-3.5 underline underline-offset-2 hover:text-[var(--text-1)]">Terms of Use</Link> and <Link href="/privacy" className="-my-3.5 inline-block py-3.5 underline underline-offset-2 hover:text-[var(--text-1)]">Privacy Policy</Link>.
          </p>
        )}
        <p className="text-2 mt-5 text-center text-[14.5px]">
          {signup ? "Already have an account?" : "New to Pocket Cards?"}{" "}
          <Link href={other} className="inline-flex min-h-11 items-center font-semibold text-[var(--color-champagne)] hover:underline">{signup ? "Sign in" : "Create an account"}</Link>
        </p>
      </div>
    </main>
  );
}
