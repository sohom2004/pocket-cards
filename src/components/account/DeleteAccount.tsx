"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { useSession } from "@/components/providers";
import { Field, Spinner } from "@/components/ui";

const DANGER_NOTE = { color: "var(--color-oxblood-soft)", background: "rgba(125,58,61,0.2)", borderColor: "rgba(211,161,156,0.22)" } as const;

/** Delete an account with its email and password. Works signed in or out, on the web or in the app. */
export function DeleteAccountForm() {
  const { user, setUser } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.account.delete(user ? { password } : { email: email.trim(), password });
      setUser(null);
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="glass rounded-[26px] p-5 sm:p-6" role="status">
        <h2 className="!mt-0 text-[19px] font-semibold">Your account is deleted</h2>
        <p className="text-2 mt-2 text-[15px] leading-relaxed">Your profile, cards, images, holder and published designs are gone, and your card links no longer work.</p>
        <Link href="/" className="btn mt-5">Back to Pocket Cards</Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="glass flex flex-col gap-4 rounded-[26px] p-5 sm:p-6" noValidate>
      {user ? (
        <p className="text-2 text-[15px]">Signed in as <strong className="text-[var(--text-1)]">{user.email}</strong>. Enter your password to confirm.</p>
      ) : (
        <Field label="Email">
          <input className="input" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@company.com" />
        </Field>
      )}
      <Field label="Password" hint={<Link href="/forgot" className="inline-flex min-h-11 items-center font-medium text-[var(--color-champagne)] hover:underline">Forgot password?</Link>}>
        <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[14.5px] leading-snug">
        <input type="checkbox" className="mt-1 size-5 flex-none accent-[var(--color-champagne)]" checked={sure} onChange={(e) => setSure(e.target.checked)} />
        <span>I understand this deletes my account and everything in it for good, and can&rsquo;t be undone.</span>
      </label>
      {error && <p role="alert" className="rounded-xl border px-3.5 py-2.5 text-[13.5px]" style={DANGER_NOTE}>{error}</p>}
      <button type="submit" className="btn btn-danger btn-lg btn-block" disabled={busy || !sure || !password || (!user && !email.trim())}>
        {busy && <Spinner />}Delete My Account
      </button>
    </form>
  );
}
