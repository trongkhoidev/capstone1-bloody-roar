import { AdminView } from "@/components/admin/admin-view";
import { guardRoute } from "@/lib/server-session";

export const dynamic = "force-dynamic";

export default async function DisputePage({ params }: { params: { id: string } }) {
  await guardRoute(["ADMIN"]);
  return <AdminView disputeId={params.id} />;
}
