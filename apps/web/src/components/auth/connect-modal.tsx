// apps/web/src/components/auth/connect-modal.tsx
"use client";

import { toast } from "@/lib/toast";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { X, AlertCircle, RotateCw, ChevronRight, ShieldCheck } from "lucide-react";
import { WolfLogo } from "@/components/ui/wolf-logo";
import { WalletLogo } from "./wallet-icons";
import { useAuthStore } from "../../lib/store/use-auth-store";
import {
  METAMASK,
  ACTIVE_CHAIN,
  hasInjectedProvider,
  connectInjectedWallet,
  ensureActiveChain,
  signMessageWithInjected,
} from "../../lib/web3/client";
import { setWalletKind } from "@/lib/web3/wallet-kind";

interface ConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ConnectModal({ isOpen, onClose }: ConnectModalProps) {
  const [isDetected, setIsDetected] = useState(false);

  const router = useRouter();
  const pathname = usePathname();

  const { status, error, loginWithSignature, clearError, setStatus } = useAuthStore();

  const isProcessing =
    status === "connecting" || status === "signing" || status === "requesting_nonce" || status === "verifying" || status === "authenticated";

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef({ onClose, busy: false });
  closeRef.current = { onClose, busy: isProcessing };

  useEffect(() => {
    if (!isOpen) return;
    setIsDetected(hasInjectedProvider(METAMASK.id));
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusable = () => [...(dialog?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex='-1'])") ?? [])];
    (focusable()[0] ?? dialog)?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !closeRef.current.busy) return closeRef.current.onClose();
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) return event.preventDefault();
      if (!dialog?.contains(document.activeElement) || (event.shiftKey && document.activeElement === first)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      opener?.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleConnect = async () => {
    clearError();
    if (!hasInjectedProvider(METAMASK.id)) {
      toast.error("MetaMask Extension not detected.");
      return;
    }
    try {
      const address = await connectInjectedWallet(METAMASK.id);
      await ensureActiveChain(METAMASK.id);
      const success = await loginWithSignature(address, (msg) => signMessageWithInjected(address, msg, METAMASK.id));
      if (!success) return;
      setWalletKind("injected");
      onClose();
      router.replace(`${pathname}${window.location.search}`);
      router.refresh();
    } catch (err: unknown) {
      setStatus("error", err instanceof Error ? err.message : "Unable to connect wallet. Please try again.");
    }
  };

  const handleBack = () => {
    clearError();
    setStatus("idle");
  };

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60"
      data-testid="connect-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isProcessing) onClose();
      }}
    >
      <div
        className="modal animate-fade-in"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby="login-t"
        data-testid="connect-modal"
      >
        <div className="mh">
          <WolfLogo size={38} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 id="login-t" style={{ fontSize: 16, fontWeight: 700, margin: 0, color: "var(--ink)" }}>
              {isProcessing ? "Connecting to MetaMask…" : "Sign in to Bloody-Roar"}
            </h2>
            <p style={{ fontSize: 12, color: "var(--ink-3)", margin: "2px 0 0 0" }}>
              {isProcessing ? "Confirm the request in your MetaMask window." : "Your wallet is your account. New wallets get an account on first sign-in."}
            </p>
          </div>
          <button
            type="button"
            className="ibtn"
            aria-label="Close"
            onClick={onClose}
            disabled={status === "authenticated"}
            style={{ width: 32, height: 32, marginLeft: 8 }}
          >
            <X className="ico" style={{ width: 14, height: 14 }} />
          </button>
        </div>

        <div className="mb">
          {isProcessing || error ? (
            <div className="states" style={{ width: "100%" }}>
              {status === "signing" && (
                <div className="st">
                  <div className="st-h">
                    <span className="dot" style={{ background: "var(--warn)" }} />
                    Waiting for signature
                  </div>
                  <div className="siwe">
                    bloody-roar.app wants you to sign in with your Ethereum account:
                    {"\n\n"}Sign in to Bloody-Roar.
                    {"\n\n"}URI: https://bloody-roar.app
                    {"\n"}Version: 1
                    {"\n"}Chain ID: {ACTIVE_CHAIN.chainId}
                  </div>
                  <p style={{ color: "var(--ink-2)", fontSize: "12.5px" }}>
                    Sign the one-time SIWE message in MetaMask. No gas fee is charged.
                  </p>
                  <button type="button" onClick={handleBack} className="btn btn-g btn-sm" style={{ alignSelf: "flex-start" }}><X aria-hidden="true" />
                    Cancel
                  </button>
                </div>
              )}

              {(status === "connecting" || status === "requesting_nonce" || status === "verifying") && (
                <div className="st">
                  <div className="st-h">
                    <span className="spin" aria-hidden="true" />
                    {status === "connecting" ? "Connecting…" : status === "requesting_nonce" ? "Requesting authentication challenge..." : "Verifying signature..."}
                  </div>
                  <p style={{ color: "var(--ink-2)" }}>Securing your session with the Bloody-Roar backend.</p>
                </div>
              )}

              {status === "authenticated" && (
                <div className="st">
                  <div className="st-h" style={{ color: "var(--ok)" }}>
                    <span className="dot" style={{ background: "var(--ok)" }} />
                    Connected successfully!
                  </div>
                  <p style={{ color: "var(--ink-2)" }}>Entering Bloody-Roar workspace...</p>
                </div>
              )}

              {error && (
                <div className="st">
                  <div className="st-h" style={{ color: "var(--bad)" }}>
                    <AlertCircle className="ico" />
                    Connection failed
                  </div>
                  <p className="err">{error}</p>
                  <button type="button" onClick={handleBack} className="btn btn-o btn-sm" style={{ alignSelf: "flex-start" }}><RotateCw aria-hidden="true" />
                    Try again
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <button type="button" data-testid="wallet-btn-metamask" onClick={handleConnect} className="wopt wopt-main">
                <span className="wlogo wlogo-lg">
                  <WalletLogo walletId={METAMASK.id} size={40} />
                </span>
                <span className="wopt-txt">
                  <span>Continue with MetaMask</span>
                  <span className="wopt-sub">{isDetected ? "Extension found in this browser" : "Browser extension required"}</span>
                </span>
                {isDetected && <span className="badge b-open" style={{ marginLeft: "auto" }}>Detected</span>}
                <ChevronRight aria-hidden="true" className="ico" style={{ marginLeft: isDetected ? 0 : "auto", color: "var(--ink-3)" }} />
              </button>

              {!isDetected && (
                <p style={{ fontSize: 12.5, color: "var(--ink-2)", margin: 0 }}>
                  No MetaMask yet?{" "}
                  <a href="https://metamask.io/download/" target="_blank" rel="noreferrer" style={{ color: "var(--link)" }}>
                    Install the extension
                  </a>
                  , then reload this page.
                </p>
              )}

              <div className="how">
                <b style={{ color: "var(--ink)" }}>What happens next</b>
                <ol className="steps">
                  <li><span className="mono">1</span><span>MetaMask connects to this site.</span></li>
                  <li><span className="mono">2</span><span>We ask it to switch to {ACTIVE_CHAIN.name} (chain <span className="mono">{ACTIVE_CHAIN.chainId}</span>).</span></li>
                  <li><span className="mono">3</span><span>You sign a one-time message. No transaction, no gas.</span></li>
                </ol>
              </div>

              <p style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12, color: "var(--ink-3)", margin: 0 }}>
                <ShieldCheck aria-hidden="true" style={{ width: 14, height: 14, flex: "none", marginTop: 1 }} />
                <span>
                  We never ask for your seed phrase. By signing in you accept the{" "}
                  <Link href="/guide" prefetch onClick={onClose} style={{ color: "var(--link)" }}>
                    escrow rules
                  </Link>
                  .
                </span>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
