"use client";

// apps/web/src/app/providers.tsx
// Global providers wrapper

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { AuthStoreContext, createAuthStore, useAuthStore, type AuthUser } from "@/lib/store/use-auth-store";
import { Toaster } from "@/components/ui/toaster";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { getWalletKind } from "@/lib/web3/wallet-kind";
import { UiPreferencesProvider } from "@/lib/ui-preferences";
import type { Language } from "@/lib/i18n";

export function Providers({ children, initialUser, initialLanguage = "en" }: { children: ReactNode; initialUser?: AuthUser | null | undefined; initialLanguage?: Language }) {
  const [authStore] = useState(() => initialUser === undefined ? useAuthStore : createAuthStore(initialUser));
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000, // 1 minute
            retry: 1,
          },
        },
      })
  );

  useEffect(() => {
    // Remove JWTs persisted by older builds. Authentication now uses an
    // HttpOnly cookie managed by the server.
    window.localStorage.removeItem("bloody-roar-auth");
    if (initialUser === undefined) void authStore.getState().restoreSession();
  }, [authStore, initialUser]);

  useEffect(() => authStore.subscribe((state, previous) => {
    if (previous.user && previous.user.id !== state.user?.id) {
      queryClient.removeQueries({ queryKey: ["dashboard", previous.user.id] });
    }
    if (previous.user && !state.user) {
      queryClient.removeQueries({ queryKey: ["issue-detail"] });
      queryClient.removeQueries({ queryKey: ["notifications"] });
    }
  }), [authStore, queryClient]);

  useEffect(() => {
    type Wallet = Record<"on" | "removeListener", ((event: "accountsChanged", handler: (accounts: string[]) => void) => void) | undefined>;
    const wallet = (window as Window & { ethereum?: Wallet }).ethereum;
    const onAccounts = (accounts: string[]) => {
      if (accounts.length === 0 && getWalletKind() !== "in-app" && authStore.getState().user) authStore.getState().logout();
    };
    wallet?.on?.("accountsChanged", onAccounts);
    return () => wallet?.removeListener?.("accountsChanged", onAccounts);
  }, [authStore]);

  return (
    <AuthStoreContext.Provider value={authStore}>
      <UiPreferencesProvider initialLanguage={initialLanguage}>
        <QueryClientProvider client={queryClient}>{children}<Toaster /><ConfirmDialog /></QueryClientProvider>
      </UiPreferencesProvider>
    </AuthStoreContext.Provider>
  );
}
