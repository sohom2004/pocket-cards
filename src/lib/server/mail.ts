/**
 * Outgoing email, used for password resets. One sender for the whole app, chosen by env vars:
 *   1. SMTP (e.g. Gmail): SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, optional EMAIL_FROM.
 *      Gmail: smtp.gmail.com, port 465, your address, and a Google "app password".
 *   2. Resend's HTTP API: RESEND_API_KEY + EMAIL_FROM.
 *   3. Neither: nothing is sent; the message is written to the server log (local development).
 */
import nodemailer, { type Transporter } from "nodemailer";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const env = (k: string) => process.env[k]?.trim() || undefined;

const smtpConfigured = () => !!(env("SMTP_HOST") && env("SMTP_USER") && env("SMTP_PASS"));
const resendConfigured = () => !!(env("RESEND_API_KEY") && env("EMAIL_FROM"));
export const mailConfigured = () => smtpConfigured() || resendConfigured();

let transport: Transporter | null = null;
function smtp(): Transporter {
  if (transport) return transport;
  const port = Number(env("SMTP_PORT") ?? 465);
  transport = nodemailer.createTransport({
    host: env("SMTP_HOST"),
    port,
    secure: port === 465, // 465 = TLS from the start; 587 upgrades with STARTTLS
    requireTLS: port !== 465,
    auth: { user: env("SMTP_USER"), pass: env("SMTP_PASS") },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return transport;
}

/** Returns true when the provider accepted the message. Never throws. */
export async function sendMail(mail: Mail): Promise<boolean> {
  if (smtpConfigured()) {
    try {
      const user = env("SMTP_USER")!;
      // Gmail only sends as the signed-in account (or its verified aliases).
      const from = env("EMAIL_FROM") ?? `Pocket Cards <${user}>`;
      await smtp().sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
      return true;
    } catch (e) {
      console.error("[mail] SMTP send failed:", (e as Error).message);
      return false;
    }
  }
  if (resendConfigured()) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${env("RESEND_API_KEY")}`, "content-type": "application/json" },
        body: JSON.stringify({ from: env("EMAIL_FROM"), to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) console.error(`[mail] provider returned ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
      return res.ok;
    } catch (e) {
      console.error("[mail] send failed", e);
      return false;
    }
  }
  console.info(`[mail] Email is not configured (SMTP_* or RESEND_API_KEY). Would send to ${mail.to}: ${mail.subject}\n${mail.text}`);
  return false;
}
