import Link from "next/link";
import { Logo } from "@/components/icons";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[460px] flex-col items-center justify-center px-6 text-center">
      <Logo size={40} />
      <h1 className="mt-6 text-[28px] font-semibold">This card isn't here anymore</h1>
      <p className="text-2 mt-3 text-[15.5px] leading-relaxed">The link may be mistyped, or its owner removed the card.</p>
      <Link href="/" className="btn btn-primary mt-7">Go to Pocket Cards</Link>
    </main>
  );
}
