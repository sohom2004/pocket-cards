import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPassword } from "@/components/PasswordReset";

// The reset token is in this page's URL: never leak it to other sites through Referer.
export const metadata: Metadata = { title: "Reset Password", referrer: "no-referrer", robots: { index: false } };

export default function Page() {
  return (
    <Suspense>
      <ResetPassword />
    </Suspense>
  );
}
