"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { HOLDER_SLOT_SIZE, type UserSettings } from "@/lib/types";
import { api, errorMessage } from "@/lib/client/api";
import { ANDROID_APP_VERSION } from "@/lib/client/app-links";
import { useSession, useToast } from "@/components/providers";
import { UpdateLink, UpdateSteps, useAppUpdate } from "@/components/shell/AppUpdate";
import { ConfirmSheet, Field, PageHeader, Sheet, Spinner, Switch } from "@/components/ui";
import { IconGem, IconHolder, IconLogout, IconPhoneDown, IconPlus, IconTrash, IconUser } from "@/components/icons";

function Section({ icon, title, children, description }: { icon: React.ReactNode; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="panel p-5 sm:p-6">
      <div className="mb-4 flex items-start gap-3.5">
        <span className="grid size-10 flex-none place-items-center rounded-[13px] border border-white/10 bg-white/5 text-[var(--color-champagne)]">{icon}</span>
        <div className="min-w-0 pt-0.5">
          <h2 className="text-[17px] font-semibold">{title}</h2>
          {description && <p className="text-2 mt-0.5 text-[13.5px] leading-relaxed">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export default function SettingsPage() {
  const toast = useToast();
  const { user, setUser, refresh } = useSession();
  const app = useAppUpdate();
  const [updateStarted, setUpdateStarted] = useState(false);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [premiumBusy, setPremiumBusy] = useState(false);
  const [expanding, setExpanding] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    api.settings.get().then(setSettings).catch((e) => toast(errorMessage(e), "danger"));
  }, [toast]);

  const togglePremium = async (premium: boolean) => {
    setPremiumBusy(true);
    try {
      setSettings(await api.settings.update({ premium }));
      await refresh();
      toast(premium ? "Premium is on. Custom designs are unlocked." : "Premium is off", "success");
    } catch (e) {
      toast(errorMessage(e), "danger");
    } finally {
      setPremiumBusy(false);
    }
  };

  const addHolder = async () => {
    setExpanding(true);
    try {
      const u = await api.holder.expand();
      setUser(u);
      toast(`You now have ${u.holders} holders`, "success");
    } catch (e) {
      toast(errorMessage(e), "danger");
    } finally {
      setExpanding(false);
    }
  };

  const signOut = async () => {
    try {
      await api.auth.logout();
    } finally {
      setUser(null);
      // Full navigation so nothing from this account stays in the client cache.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a hard reload is intended: it clears the previous account's client state
      window.location.assign("/");
    }
  };

  const deleteAccount = async () => {
    setDeleteError(null);
    setDeleteBusy(true);
    try {
      await api.account.delete({ password: deletePassword });
      setUser(null);
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a hard reload is intended: nothing of the deleted account may stay in the client
      window.location.assign("/");
    } catch (e) {
      setDeleteError(errorMessage(e));
      setDeleteBusy(false);
    }
  };

  if (!user) return null;
  const premium = settings?.premium ?? user.premium;

  return (
    <div className="mx-auto max-w-[760px]">
      <PageHeader eyebrow="Settings" title="Settings" />
      <div className="flex flex-col gap-4">
        <Section icon={<IconUser />} title="Profile">
          <dl className="overflow-hidden rounded-2xl border border-white/8 bg-white/[0.03] text-[15px]">
            {[["Name", user.name], ["Handle", `@${user.handle}`], ["Email", user.email], ["Member since", new Date(user.createdAt).toLocaleDateString(undefined, { month: "long", year: "numeric" })]].map(([k, v], i) => (
              <div key={k} className={`flex min-h-[50px] items-center justify-between gap-4 px-4 py-2 ${i ? "border-t border-white/8" : ""}`}>
                <dt className="text-2 flex-none text-[14px]">{k}</dt>
                <dd className="min-w-0 text-right [overflow-wrap:anywhere]" data-selectable>{v}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section icon={<IconGem />} title="Premium" description="Unlocks fully custom designs — describe any silhouette, like a card shaped like a microchip, and it's cut to shape.">
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3.5">
            <div>
              <p className="text-[15px] font-medium">Premium features</p>
              <p className="text-3 text-[12.5px]">{premium ? "On. Custom Design is available when you create a card." : "Off. Preview toggle — no payment is taken."}</p>
            </div>
            <Switch label="Premium features" checked={premium} onChange={togglePremium} disabled={premiumBusy || !settings} />
          </div>
        </Section>

        <Section icon={<IconHolder />} title="Holders" description={`Each holder keeps ${HOLDER_SLOT_SIZE} cards.`}>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3.5">
            <div>
              <p className="text-[15px] font-medium tabular-nums">{user.holders} {user.holders === 1 ? "holder" : "holders"} · {user.holders * HOLDER_SLOT_SIZE} slots</p>
              <p className="text-3 text-[12.5px]">Add another whenever you run out of room.</p>
            </div>
            <button type="button" className="btn" onClick={addHolder} disabled={expanding}>{expanding ? <Spinner /> : <IconPlus />}Add Holder</button>
          </div>
        </Section>

        {app && (
          <Section icon={<IconPhoneDown />} title="Android app">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3.5">
              <div className="min-w-[150px] flex-1">
                <p className="text-[15px] font-medium tabular-nums [overflow-wrap:anywhere]">Version {app.installed}</p>
                <p className="text-3 text-[12.5px]" aria-live="polite">
                  {app.status === "current" && "Up to date"}
                  {app.status === "unknown" && "This is a test build, so updates aren\u2019t offered here."}
                  {app.status === "outdated" && (updateStarted ? <UpdateSteps /> : `Version ${ANDROID_APP_VERSION} is available.`)}
                </p>
              </div>
              {app.status === "outdated" && <UpdateLink started={updateStarted} onStart={() => setUpdateStarted(true)} />}
            </div>
          </Section>
        )}

        <Section icon={<IconTrash />} title="Delete account" description="Removes your profile, cards, images, holder and published designs for good. Your card links stop working.">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3.5">
            <p className="text-3 min-w-0 flex-1 text-[12.5px]">This can&rsquo;t be undone.</p>
            <button type="button" className="btn btn-danger" onClick={() => { setDeletePassword(""); setDeleteError(null); setDeleting(true); }}>Delete Account</button>
          </div>
        </Section>

        <div className="flex justify-center pt-2">
          <button type="button" className="btn btn-danger" onClick={() => setConfirmOut(true)}><IconLogout />Sign Out</button>
        </div>
        <p className="text-3 flex flex-wrap justify-center gap-x-5 text-[13px]">
          <Link href="/privacy" className="inline-flex min-h-11 items-center hover:text-[var(--text-1)]">Privacy Policy</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center hover:text-[var(--text-1)]">Terms of Use</Link>
        </p>
      </div>
      <Sheet
        open={deleting}
        onClose={() => { if (!deleteBusy) setDeleting(false); }}
        title="Delete your account?"
        size="sm"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setDeleting(false)} disabled={deleteBusy}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={deleteAccount} disabled={deleteBusy || !deletePassword}>{deleteBusy && <Spinner />}Delete Account</button>
          </>
        }
      >
        <p className="text-2 text-[15px] leading-relaxed">Everything in your account is deleted straight away: your profile, every card and its link, your images, your holder and notes, and the designs you published. This can&rsquo;t be undone.</p>
        <Field label="Enter your password to confirm" className="mt-4">
          <input className="input" type="password" autoComplete="current-password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && deletePassword && !deleteBusy) deleteAccount(); }} />
        </Field>
        {deleteError && <p role="alert" className="mt-3 rounded-xl border px-3.5 py-2.5 text-[13.5px]" style={{ color: "var(--color-oxblood-soft)", background: "rgba(125,58,61,0.2)", borderColor: "rgba(211,161,156,0.22)" }}>{deleteError}</p>}
      </Sheet>
      <ConfirmSheet open={confirmOut} onClose={() => setConfirmOut(false)} onConfirm={signOut} title="Sign out?" body="Your cards and holder stay safe. Sign back in any time." confirmLabel="Sign Out" />
    </div>
  );
}
