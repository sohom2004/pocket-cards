import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/LegalPage";
import { SUPPORT_EMAIL } from "@/lib/support";

export const metadata: Metadata = { title: "Terms of Use", description: "The rules for using Pocket Cards and for what you put on cards and in the gallery." };

export default function Page() {
  return (
    <LegalPage title="Terms of Use" updated="9 December 2026">
      <p>By creating an account or using Pocket Cards (the website or the Android app) you agree to these terms.</p>

      <h2>Your account</h2>
      <p>Keep your password to yourself; you are responsible for what happens under your account. You can delete your account at any time in Settings or on the <Link href="/account/delete">delete account</Link> page.</p>

      <h2>What you may put on cards and in the gallery</h2>
      <p>Cards and published designs are your content and you are responsible for them. Do not create, share or publish anything that:</p>
      <ul>
        <li>pretends to be another person or organisation, or uses their name, logo or contact details without permission;</li>
        <li>is unlawful, or promotes violence, hatred or harassment;</li>
        <li>is sexually explicit, or exploits or endangers children in any way;</li>
        <li>is spam, a scam, or meant to mislead people about who they are dealing with;</li>
        <li>contains someone else&rsquo;s private information, or infringes someone else&rsquo;s copyright or trademark.</li>
      </ul>
      <p>You keep the rights to your content. You give us permission to store and display it so the service can work: showing a card to people who open its link, and showing a published design in the gallery.</p>

      <h2>Reporting and removal</h2>
      <p>Every shared card and every gallery design has a Report option. We review reports and may remove content, or close accounts, that break these rules. You can also write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>

      <h2>The service</h2>
      <p>Pocket Cards is provided as it is, without a guarantee that it will always be available or free of errors. Designs suggested by the generator are produced automatically; check a card before you share it. To the extent the law allows, we are not liable for losses that result from using the service.</p>

      <h2>Changes</h2>
      <p>We may update these terms. If a change matters, we will update the date above and say so on this page. Continuing to use Pocket Cards after a change means you accept it.</p>
    </LegalPage>
  );
}
