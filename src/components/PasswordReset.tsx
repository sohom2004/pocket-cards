"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { useSession } from "@/components/providers";
import { Field, Spinner } from "@/components/ui";
import { IconCheck, Logo } from "@/components/icons";

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[420px] content-center px-5 py-10">
      <Link href="/" className="mb-5 inline-flex min-h-11 items-center gap-2.5 justify-self-start" aria-label="Pocket Cards home">
        <Logo size={30} />
        <span className="text-[17px] font-semibold tracking-tight">Pocket Cards</span>
      </Link>
      <h1 className="text-[32px] font-semibold leading-tight">{title}</h1>
      <p className="text-2 mt-2 text-[15.5px]">{subtitle}</p>
      {children}
    </main>
  );
}

function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl border px-3.5 py-2.5 text-[13.5px]" style={{ color: "var(--color-oxblood-soft)", background: "rgba(125,58,61,0.2)", borderColor: "rgba(211,161,156,0.22)" }}>
      {children}
    </p>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.auth.forgot({ email: email.trim() });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Shell title="Check your email" subtitle={`If ${email.trim()} has an account, a link to reset the password is on its way. It expires in 30 minutes.`}>
        <div className="glass mt-7 flex flex-col gap-3 rounded-[26px] p-5 sm:p-6">
          <p className="text-2 text-[14px] leading-relaxed">Nothing arrived? Check spam, or try again in a few minutes.</p>
          <button type="button" className="btn btn-block" onClick={() => setSent(false)}>Use a Different Email</button>
          <Link href="/login" className="btn btn-primary btn-block">Back to Sign In</Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell title="Forgot your password?" subtitle="Enter your account email and we'll send you a link to choose a new one.">
      <form onSubmit={submit} className="glass mt-7 flex flex-col gap-4 rounded-[26px] p-5 sm:p-6" noValidate>
        <Field label="Email">
          <input className="input" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required maxLength={254} placeholder="you@company.com" autoFocus />
        </Field>
        {error && <ErrorNote>{error}</ErrorNote>}
        <button type="submit" className="btn btn-primary btn-lg btn-block mt-1" disabled={busy || !/^\S+@\S+\.\S+$/.test(email.trim())}>
          {busy && <Spinner />}Send Reset Link
        </button>
      </form>
      <p className="text-2 mt-5 text-center text-[14.5px]">
        Remembered it? <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-[var(--color-champagne)] hover:underline">Sign in</Link>
      </p>
    </Shell>
  );
}

export function ResetPassword() {
  const params = useSearchParams();
  const router = useRouter();
  const { setUser } = useSession();
  // Read the token once, then drop it from the address bar and history.
  const [token] = useState(() => params.get("token") ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", "/reset");
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const user = await api.auth.reset({ token, password });
      setUser(user);
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <Shell title="Link not valid" subtitle="This reset link is incomplete. Open the link from your email again, or request a new one.">
        <Link href="/forgot" className="btn btn-primary btn-lg btn-block mt-7">Request a New Link</Link>
      </Shell>
    );
  }

  if (done) {
    return (
      <Shell title="Password updated" subtitle="You're signed in. Any other devices using your old password have been signed out.">
        <div className="mt-7 flex items-center gap-2 text-[var(--color-champagne)]"><IconCheck size={18} /><span className="text-[15px]">All set</span></div>
        <button type="button" className="btn btn-primary btn-lg btn-block mt-6" onClick={() => router.push("/holder")}>Open My Holder</button>
      </Shell>
    );
  }

  return (
    <Shell title="Choose a new password" subtitle="Pick something you haven't used here before.">
      <form onSubmit={submit} className="glass mt-7 flex flex-col gap-4 rounded-[26px] p-5 sm:p-6" noValidate>
        <Field label="New password" hint="At least 8 characters.">
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} maxLength={200} autoFocus />
        </Field>
        <Field label="Confirm new password">
          <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required minLength={8} maxLength={200} />
        </Field>
        {error && (
          <ErrorNote>
            {error}
            {/expired|invalid/i.test(error) && <> <Link href="/forgot" className="font-semibold underline">Request a new link</Link></>}
          </ErrorNote>
        )}
        <button type="submit" className="btn btn-primary btn-lg btn-block mt-1" disabled={busy || !password || !confirm}>
          {busy && <Spinner />}Save New Password
        </button>
      </form>
    </Shell>
  );
}
