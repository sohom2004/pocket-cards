import type { Metadata } from "next";
import { ForgotPassword } from "@/components/PasswordReset";

export const metadata: Metadata = { title: "Forgot Password" };

export default function Page() {
  return <ForgotPassword />;
}
