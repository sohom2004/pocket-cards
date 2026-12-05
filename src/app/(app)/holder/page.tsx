import type { Metadata } from "next";
import { HolderView } from "@/components/holder/HolderView";

export const metadata: Metadata = { title: "Holder" };

export default function HolderPage() {
  return <HolderView />;
}
