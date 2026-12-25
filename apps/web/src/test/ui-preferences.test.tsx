import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiPreferencesProvider, useUiPreferences } from "@/lib/ui-preferences";
import { UiPreferenceControls } from "@/components/layout/ui-preference-controls";
import { LANGUAGE_COOKIE, translate } from "@/lib/i18n";

function PreferenceProbe() {
  const { theme, t } = useUiPreferences();
  return <p>{theme}|{t("marketplace")}</p>;
}

function LanguageProbe() {
  const { setLanguage, t } = useUiPreferences();
  return <button onClick={() => setLanguage("vi")}>{t("Could not load comments.")}</button>;
}

describe("UI preferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark", "light");
    document.documentElement.removeAttribute("data-theme");
  });

  afterEach(() => cleanup());

  it("switches theme and applies the matching document class", () => {
    render(<UiPreferencesProvider><UiPreferenceControls /><PreferenceProbe /></UiPreferencesProvider>);

    fireEvent.click(screen.getByTestId("theme-toggle"));

    expect(screen.getByText("dark|Bounties")).toBeInTheDocument();
    expect(window.localStorage.getItem("bloody-roar-theme")).toBe("dark");
    expect(document.documentElement).toHaveClass("dark");
  });

  it("switches to Vietnamese, updates the document language and remembers it in a cookie", () => {
    render(<UiPreferencesProvider><LanguageProbe /></UiPreferencesProvider>);

    fireEvent.click(screen.getByRole("button", { name: "Could not load comments." }));

    expect(screen.getByRole("button")).toHaveTextContent("Không tải được bình luận.");
    expect(document.documentElement.lang).toBe("vi");
    expect(document.cookie).toContain(`${LANGUAGE_COOKIE}=vi`);
  });

  it("starts in the language the server read from the cookie", () => {
    render(<UiPreferencesProvider initialLanguage="vi"><PreferenceProbe /></UiPreferencesProvider>);
    expect(screen.getByText("light|Bounty")).toBeInTheDocument();
  });
});

describe("translate", () => {
  it("fills in variables in both languages", () => {
    expect(translate("en", "{count} of {total} checks passed", { count: 2, total: 3 })).toBe("2 of 3 checks passed");
    expect(translate("vi", "{count} of {total} checks passed", { count: 2, total: 3 })).toBe("Đạt 2/3 phép kiểm tra");
  });

  it("recognises a stored English message that already contains its values", () => {
    expect(translate("vi", "The deposit for “Fix {login}” was recorded on-chain.")).toBe("Khoản đặt cọc cho “Fix {login}” đã được ghi nhận trên blockchain.");
  });

  it("keeps text it has no translation for", () => {
    expect(translate("vi", "Written by a user")).toBe("Written by a user");
  });
});
