import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/LegalPage";
import { SUPPORT_EMAIL } from "@/lib/support";

export const metadata: Metadata = { title: "Privacy Policy", description: "What Pocket Cards stores, why, who can see it, and how to delete it." };

export default function Page() {
  return (
    <LegalPage title="Privacy Policy" updated="9 December 2026">
      <p>This policy covers the Pocket Cards website and the Pocket Cards app for Android. They are the same service: the app shows the same pages and stores nothing extra.</p>

      <h2>What we store</h2>
      <ul>
        <li><strong>Your account:</strong> name, email address, handle, and your password in hashed form (we cannot read it).</li>
        <li><strong>Your cards:</strong> whatever you put on a card, such as name, title, company, email, phone, website, address, links, and any logo or image you upload.</li>
        <li><strong>Your holder:</strong> which cards you have collected and the private notes you add to them.</li>
        <li><strong>Designs you publish</strong> to the gallery. Your contact details are replaced with sample content before a design is published.</li>
        <li><strong>Sign-in sessions:</strong> one cookie that keeps you signed in. It is not used for advertising or tracking.</li>
        <li><strong>Reports</strong> you send about a card or a design.</li>
      </ul>
      <p>We do not run ads, we do not use analytics or tracking tools, and we do not sell or rent your data.</p>

      <h2>Who can see what</h2>
      <ul>
        <li>A card is visible to anyone who has its link or QR code. Share it only with people you want to have those details.</li>
        <li>Published designs, with your name and handle as the author, are visible to every signed-in user.</li>
        <li>Your holder, your notes and your account details are visible only to you.</li>
      </ul>

      <h2>Services we rely on</h2>
      <ul>
        <li><strong>Hosting and database:</strong> the service runs on Vercel and stores its data with Supabase. They process the data on our behalf and keep routine server logs (such as IP address and time of request).</li>
        <li><strong>Card generator:</strong> when you ask for designs, the description, website address and details you typed are sent to an AI model provider to produce them. If you give a website, we fetch that public page to read its colours, logo and background.</li>
        <li><strong>Email:</strong> password-reset emails are sent through an email provider to the address on your account.</li>
      </ul>

      <h2>The Android app</h2>
      <ul>
        <li><strong>Motion sensors:</strong> the app reads the phone&rsquo;s tilt so a card moves as you move the phone. The readings are used on the device only. They are never stored or sent anywhere.</li>
        <li><strong>Files:</strong> when you choose a logo or image, only the file you pick is uploaded. The app does not ask for access to your photos, contacts, location, camera or microphone.</li>
        <li><strong>Saving a contact</strong> hands a contact file to your phone&rsquo;s contacts app. Pocket Cards never reads your contacts.</li>
      </ul>

      <h2>Keeping and deleting</h2>
      <p>We keep your data for as long as you have an account. You can delete a card, a note or a published design at any time, and you can delete your whole account in Settings or on the <Link href="/account/delete">delete account</Link> page. Deleting your account removes your profile, cards, uploaded images, holder, notes and published designs straight away, and removes your cards from other people&rsquo;s holders. Copies in our providers&rsquo; routine backups are overwritten on their normal schedule.</p>
      <p>When you enter a website address to design a card, we may store the logo we find on that site, its background picture and the main photo of its first screen. Those copies aren&rsquo;t linked to your account, so they stay when you delete your account.</p>

      <h2>Security</h2>
      <p>Connections are encrypted (HTTPS), passwords are stored only as salted hashes, and sign-in cookies cannot be read by scripts. No system is perfectly secure; tell us if you think your account has been accessed by someone else.</p>

      <h2>Children</h2>
      <p>Pocket Cards is a tool for sharing professional contact details and is not directed to children under 13. We do not knowingly collect their data.</p>

      <h2>Changes and contact</h2>
      <p>If this policy changes in a way that matters, we will update the date above and say so on this page. Questions or requests about your data: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>
    </LegalPage>
  );
}
