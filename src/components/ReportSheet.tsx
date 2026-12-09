"use client";

import { useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { useToast } from "@/components/providers";
import { Sheet, Spinner } from "@/components/ui";

const REASONS = [
  { id: "impersonation", label: "Pretends to be someone else" },
  { id: "spam", label: "Spam or a scam" },
  { id: "offensive", label: "Offensive or sexual content" },
  { id: "illegal", label: "Illegal or dangerous" },
  { id: "other", label: "Something else" },
] as const;
type Reason = (typeof REASONS)[number]["id"];

/** Flag a shared card or a gallery design for review. */
export function ReportSheet({ open, onClose, kind, target, what }: { open: boolean; onClose: () => void; kind: "card" | "design"; target: string; what: string }) {
  const toast = useToast();
  const [reason, setReason] = useState<Reason | null>(null);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      await api.reports.create({ kind, target, reason, details: details.trim() || undefined });
      toast("Report sent. Thank you.", "success");
      setReason(null);
      setDetails("");
      onClose();
    } catch (e) {
      toast(errorMessage(e), "danger");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Report ${what}`}
      size="sm"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={send} disabled={!reason || busy}>{busy && <Spinner />}Send Report</button>
        </>
      }
    >
      <p className="text-2 text-[14.5px] leading-relaxed">What&rsquo;s wrong with it? We review every report.</p>
      <div role="radiogroup" aria-label="Reason" className="mt-4 flex flex-col gap-2">
        {REASONS.map((r) => (
          <button key={r.id} type="button" role="radio" aria-checked={reason === r.id} onClick={() => setReason(r.id)} className={`flex min-h-12 items-center justify-between gap-3 rounded-2xl border px-4 text-left text-[15px] transition-colors ${reason === r.id ? "border-[var(--color-champagne)] bg-white/10" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"}`}>
            {r.label}
            <span className={`grid size-5 flex-none place-items-center rounded-full border ${reason === r.id ? "border-[var(--color-champagne)]" : "border-white/25"}`} aria-hidden>{reason === r.id && <span className="size-2.5 rounded-full bg-[var(--color-champagne)]" />}</span>
          </button>
        ))}
      </div>
      <label className="mt-4 block">
        <span className="field-label">Anything to add? (optional)</span>
        <textarea className="input min-h-[84px]" maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
      </label>
    </Sheet>
  );
}
