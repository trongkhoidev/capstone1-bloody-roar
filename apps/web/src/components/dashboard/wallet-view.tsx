"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, RotateCw, Wallet } from "lucide-react";
import { formatTokenAmount } from "@bloody-roar/shared/money";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { Button } from "@/components/ui/button";
import { graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { useToastState } from "@/lib/toast";
import { useUiPreferences } from "@/lib/ui-preferences";
import type { PreparedCall } from "@/lib/web3/send-prepared";
import { claimableQueryOptions, dashboardQueryOptions } from "./dashboard-query";

const PREPARE_CLAIM = `mutation PrepareClaim($recipient: String!) { prepareClaim(recipient: $recipient) { intentId method contractAddress data value } }`;
const RECORD_TX = `mutation RecordTx($id: ID!, $hash: String!) { recordTransactionSubmitted(intentId: $id, txHash: $hash) { id } }`;

export function WalletView() {
  const user = useAuthStore((state) => state.user);
  const authStatus = useAuthStore((state) => state.status);
  const { t, locale } = useUiPreferences();
  const [, setError] = useToastState("error");
  const [, setNotice] = useToastState("success");
  const [claiming, setClaiming] = useState(false);
  const queryClient = useQueryClient();
  const claimable = claimableQueryOptions(user?.id);
  const balance = useQuery(claimable);
  const { data } = useQuery(dashboardQueryOptions(user?.id));

  const withdraw = async () => {
    if (!user?.walletAddress) return;
    setClaiming(true); setError(null); setNotice(null);
    try {
      const { prepareClaim } = await graphqlRequest<{ prepareClaim: PreparedCall }>(PREPARE_CLAIM, { recipient: user.walletAddress });
      const { sendPreparedCalls } = await import("@/lib/web3/send-prepared");
      await sendPreparedCalls([prepareClaim], (intentId, txHash) => graphqlRequest(RECORD_TX, { id: intentId, hash: txHash }).then(() => undefined), user.walletAddress);
      setNotice("Payout withdrawn to your wallet.");
      queryClient.setQueryData(claimable.queryKey, { myClaimable: [] });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not withdraw funds."); }
    finally { setClaiming(false); }
  };

  if (authStatus === "restoring") return <main className="wrap"><div className="content"><div className="h-32 animate-pulse rounded-lg bg-[var(--sunk)]" /></div></main>;
  if (!user) return <main className="mx-auto max-w-4xl px-4 py-16"><AuthRequiredPanel title={t("Connect your wallet to see your money")} description={t("Rewards and refunds from finished bounties show up here.")} actionLabel={t("Connect wallet")} /></main>;

  const raw = balance.data?.raw ?? 0n;
  const received = (data?.myIssues ?? []).flatMap((task) => {
    const mine = task.clientId === user.id ? task.escrow?.clientAmountRaw : task.escrow?.developerAmountRaw;
    return task.status === "COMPLETED" && BigInt(mine ?? 0) > 0n ? [{ task, amount: formatTokenAmount(BigInt(mine!), task.token.decimals) }] : [];
  });

  return (
    <main className="wrap">
      <div className="content" style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 20 }}>
        <div>
          <h1 className="h1">{t("Wallet")}</h1>
          <p className="sub">{t("Rewards and refunds wait here until you withdraw them to your own wallet.")}</p>
        </div>

        {balance.isError ? (
          <div role="alert" className="card px-6 py-8 text-center">
            <p className="font-semibold">{t("Your balance could not be loaded")}</p>
            <button type="button" className="btn btn-o btn-sm mt-4" onClick={() => void balance.refetch()}><RotateCw aria-hidden="true" />{t("Try again")}</button>
          </div>
        ) : (
          <section className="claim" aria-label={t("Available to withdraw")}>
            <div style={{ flex: "1 1 280px" }}>
              <span className="lab">{t("Available to withdraw")}</span>
              <p className="mono claim-v" data-testid="wallet-balance">{balance.data ? formatTokenAmount(raw, 6) : "…"} <small>USDC</small></p>
              <p className="claim-note">
                {balance.data?.pending ? t("Sending to your wallet automatically…")
                  : raw > 0n ? t("Withdrawing sends all of it to {address}. Your wallet asks you to confirm once.", { address: `${user.walletAddress.slice(0, 6)}…${user.walletAddress.slice(-4)}` })
                  : t("Nothing to withdraw right now. Money lands here when a bounty is paid out or refunded.")}
              </p>
            </div>
            <Button className="btn btn-p" disabled={claiming || raw === 0n} onClick={() => void withdraw()}><Wallet />{t("Withdraw funds")}</Button>
          </section>
        )}

        {data && <section className="list">
          <div className="dl-head"><h2>{t("Money from finished bounties")}</h2></div>
          {received.length ? received.map(({ task, amount }) => (
            <Link key={task.id} href={`/issues/${task.id}`} className="drow">
              <div className="min-w-0">
                <p className="drow-t">{task.title}</p>
                <p className="drow-m">{t(task.clientId === user.id ? "Refund" : "Reward")} · {new Date(task.updatedAt).toLocaleDateString(locale)}</p>
              </div>
              <div className="drow-r">
                <span className="mono drow-a">{amount} <small>{task.token.symbol}</small></span>
                <ChevronRight className="drow-i" aria-hidden />
              </div>
            </Link>
          )) : <p className="px-6 py-8 text-center text-sm text-[var(--ink-3)]">{t("No finished bounty has paid you yet.")}</p>}
        </section>}
      </div>
    </main>
  );
}
