/** Reports of abusive shared cards or gallery designs: stored, and emailed to the operator. */
import { z } from "zod";
import { SUPPORT_EMAIL } from "../support";
import { mutate, nowIso, type ReportRecord } from "./db";
import { notFound } from "./http";
import { newId } from "./ids";
import { mailConfigured, sendMail } from "./mail";

export const REPORT_REASONS = ["spam", "impersonation", "offensive", "illegal", "other"] as const;

export const ReportSchema = z.object({
  kind: z.enum(["card", "design"]),
  /** A card's share slug, or a design id. */
  target: z.string().trim().min(1).max(64),
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(1000).optional(),
});

const MAX_STORED = 2000;
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function fileReport(input: z.infer<typeof ReportSchema>, reporterId: string | undefined, origin: string): Promise<void> {
  const report = await mutate((db): ReportRecord & { link: string } => {
    let targetId: string;
    let targetLabel: string;
    let link: string;
    if (input.kind === "card") {
      const card = db.cards.find((c) => c.slug === input.target.toLowerCase());
      if (!card) throw notFound("card_not_found");
      const owner = db.users.find((u) => u.id === card.ownerId);
      targetId = card.id;
      targetLabel = `Card "${card.spec.content.name}" by @${owner?.handle ?? "unknown"} (/c/${card.slug})`;
      link = `${origin}/c/${card.slug}`;
    } else {
      const design = db.publishedDesigns.find((d) => d.id === input.target);
      if (!design) throw notFound("design_not_found");
      const author = db.users.find((u) => u.id === design.authorId);
      targetId = design.id;
      targetLabel = `Gallery design "${design.name}" by @${author?.handle ?? "unknown"}`;
      link = `${origin}/gallery`;
    }
    const record: ReportRecord = { id: newId(), kind: input.kind, targetId, targetLabel, reason: input.reason, createdAt: nowIso() };
    if (input.details) record.details = input.details;
    if (reporterId) record.reporterId = reporterId;
    db.reports.push(record);
    if (db.reports.length > MAX_STORED) db.reports = db.reports.slice(-MAX_STORED);
    return { ...record, link };
  });
  const text = `${report.targetLabel}\nReason: ${report.reason}\n${report.details ? `Details: ${report.details}\n` : ""}Link: ${report.link}\nReport id: ${report.id}`;
  if (mailConfigured()) {
    await sendMail({ to: SUPPORT_EMAIL, subject: `Pocket Cards report: ${report.reason}`, text, html: `<pre style="font:14px/1.5 system-ui,sans-serif;white-space:pre-wrap">${escapeHtml(text)}</pre>` });
  } else {
    console.info(`[report] ${text.replace(/\n/g, " | ")}`);
  }
}
