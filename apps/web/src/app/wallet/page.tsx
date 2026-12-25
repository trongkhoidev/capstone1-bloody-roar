import { WalletView } from "@/components/dashboard/wallet-view";
import { guardRoute } from "@/lib/server-session";

export const dynamic = "force-dynamic";

export default async function WalletPage() {
  await guardRoute(["CLIENT", "DEVELOPER"]);
  return <WalletView />;
}
