import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/server/session";
import { Landing } from "@/components/landing/Landing";

/** Signed-in visitors go straight to their holder; everyone else sees the landing page. */
async function SignedInRedirect() {
  const user = await getCurrentUser();
  if (user) redirect("/holder");
  return null;
}

export default function Home() {
  return (
    <>
      <Suspense fallback={null}>
        <SignedInRedirect />
      </Suspense>
      <Landing />
    </>
  );
}
