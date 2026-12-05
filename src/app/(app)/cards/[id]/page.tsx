"use client";

import { useParams } from "next/navigation";
import { CardEditor } from "@/components/cards/CardEditor";

export default function EditCardPage() {
  const { id } = useParams<{ id: string }>();
  return <CardEditor key={id} id={id} />;
}
