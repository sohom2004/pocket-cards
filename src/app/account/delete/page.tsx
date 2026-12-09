import type { Metadata } from "next";
import { DeleteAccountForm } from "@/components/account/DeleteAccount";
import { LegalPage } from "@/components/legal/LegalPage";
import { SUPPORT_EMAIL } from "@/lib/support";

export const metadata: Metadata = { title: "Delete Your Account", description: "Delete your Pocket Cards account and all of its data." };

export default function Page() {
  return (
    <LegalPage title="Delete your Pocket Cards account">
      <p>You can delete your Pocket Cards account here, without installing or opening the app. In the app, the same option is under Settings, then Delete Account.</p>
      <h2>What is deleted</h2>
      <ul>
        <li>Your profile: name, email address, handle and password.</li>
        <li>Every card you made, the images you uploaded, and the links and QR codes that open them.</li>
        <li>Your holder and the notes in it.</li>
        <li>The designs you published to the gallery.</li>
      </ul>
      <p>Deletion happens straight away and cannot be undone. Nothing is kept, apart from copies in our hosting providers&rsquo; routine backups, which are overwritten on their normal schedule. Cards that other people created from a design you published stay with them.</p>
      <h2>Delete now</h2>
      <DeleteAccountForm />
      <p className="text-3 !mt-6 text-[13.5px]">Can&rsquo;t sign in, or want us to do it for you? Write to <a href={`mailto:${SUPPORT_EMAIL}?subject=Delete%20my%20Pocket%20Cards%20account`}>{SUPPORT_EMAIL}</a> from the email address on the account.</p>
    </LegalPage>
  );
}
