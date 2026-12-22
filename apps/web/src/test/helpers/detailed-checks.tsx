import type { ReactElement, ReactNode } from "react";
import { render } from "@testing-library/react";
import { UiPreferencesProvider } from "@/lib/ui-preferences";

const Preferences = ({ children }: { children: ReactNode }) => <UiPreferencesProvider>{children}</UiPreferencesProvider>;

export function renderDetailed(ui: ReactElement) {
  window.localStorage.setItem("bloody-roar-checks-detail", "detailed");
  return render(ui, { wrapper: Preferences });
}
