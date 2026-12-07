"use client";

import { useEffect, useState } from "react";
import { HOLDER_SLOT_SIZE, type UserSettings } from "@/lib/types";
import { api, errorMessage } from "@/lib/client/api";
import { useSession, useToast } from "@/components/providers";
import { ConfirmSheet, PageHeader, Spinner, Switch } from "@/components/ui";
import { IconGem, IconHolder, IconLogout, IconPlus, IconUser } from "@/components/icons";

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
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [premiumBusy, setPremiumBusy] = useState(false);
  const [expanding, setExpanding] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);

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
                <dd className="min-w-0 truncate text-right">{v}</dd>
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

        <div className="flex justify-center pt-2">
          <button type="button" className="btn btn-danger" onClick={() => setConfirmOut(true)}><IconLogout />Sign Out</button>
        </div>
      </div>
      <ConfirmSheet open={confirmOut} onClose={() => setConfirmOut(false)} onConfirm={signOut} title="Sign out?" body="Your cards and holder stay safe. Sign back in any time." confirmLabel="Sign Out" />
    </div>
  );
}
