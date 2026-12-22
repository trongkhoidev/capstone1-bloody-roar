import type { Metadata } from "next";
import { getServerUser } from "@/lib/server-session";
import { GuideView } from "@/components/guide/guide-view";

export const metadata: Metadata = {
  title: "Guide",
  description: "How Bloody-Roar works for clients and developers, from first sign-in to payout and disputes.",
};

export default async function GuidePage() {
  const user = await getServerUser();
  return <GuideView isAdmin={user?.role === "ADMIN"} />;
}
