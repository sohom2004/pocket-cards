import Link from "next/link";
import { Logo } from "@/components/icons";

/**
 * Shared 404 surface: an empty card slot on the dark canvas.
 * Server Component on purpose — Next ships not-found files with every route below them.
 */
export function NotFoundView({
  title = "Nothing in this pocket",
  message = "The page you’re looking for doesn’t exist, or it has moved.",
  action = { href: "/", label: "Go to Pocket Cards" },
}: {
  title?: string;
  message?: string;
  action?: { href: string; label: string };
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[520px] flex-col items-center justify-center px-6 py-16 text-center">
      <div className="nf-slot" aria-hidden>
        <div className="nf-slot-card">
          <span className="nf-slot-line w-[38%]" />
          <span className="nf-slot-line mt-[7%] w-[24%] opacity-60" />
          <span className="nf-slot-code">404</span>
        </div>
      </div>
      <div className="glass mt-10 w-full rounded-[28px] px-6 py-8 sm:px-9">
        <div className="mx-auto flex w-fit items-center gap-2.5">
          <Logo size={26} />
          <span className="text-[14px] font-semibold tracking-tight">Pocket Cards</span>
        </div>
        <h1 className="mt-5 text-[28px] font-semibold leading-[1.12]">{title}</h1>
        <p className="text-2 mx-auto mt-3 max-w-[34ch] text-[15.5px] leading-relaxed">{message}</p>
        <Link href={action.href} className="btn btn-primary mt-7">{action.label}</Link>
      </div>
    </main>
  );
}
