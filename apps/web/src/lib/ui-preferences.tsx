"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { LANGUAGE_COOKIE, richText, translate, type Language, type MessageKey, type RichParts, type Vars } from "./i18n";

export type UiTheme = "light" | "dark";

interface UiPreferences {
  theme: UiTheme;
  setTheme: (theme: UiTheme) => void;
  language: Language;
  setLanguage: (language: Language) => void;
  locale: string | undefined;
  t: (text: MessageKey | (string & {}), vars?: Vars) => string;
  rich: (text: string, parts?: RichParts) => ReactNode;
}

const inLanguage = (language: Language): Pick<UiPreferences, "language" | "locale" | "t" | "rich"> => ({
  language,
  locale: language === "vi" ? "vi-VN" : undefined,
  t: (text, vars) => translate(language, text, vars),
  rich: (text, parts) => richText(translate(language, text), parts),
});

const defaultPreferences: UiPreferences = {
  theme: "light",
  setTheme: () => undefined,
  setLanguage: () => undefined,
  ...inLanguage("en"),
};

const UiPreferencesContext = createContext<UiPreferences>(defaultPreferences);

function applyTheme(theme: UiTheme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  root.classList.toggle("light", theme === "light");
  root.style.colorScheme = theme;
  if (typeof document !== "undefined" && document.body) {
    document.body.dataset.theme = theme;
    document.body.classList.toggle("dark", theme === "dark");
    document.body.classList.toggle("light", theme === "light");
  }
}

export function UiPreferencesProvider({ children, initialLanguage = "en" }: { children: ReactNode; initialLanguage?: Language }) {
  const [language, setLanguageState] = useState(initialLanguage);
  const [theme, setThemeState] = useState<UiTheme>("light");

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("bloody-roar-theme");
    const systemPrefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
    const nextTheme: UiTheme = savedTheme === "dark" || savedTheme === "light" ? savedTheme : systemPrefersDark ? "dark" : "light";
    setThemeState(nextTheme);
    applyTheme(nextTheme);
  }, []);

  const setTheme = useCallback((next: UiTheme) => {
    setThemeState(next);
    window.localStorage.setItem("bloody-roar-theme", next);
    applyTheme(next);
  }, []);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    document.cookie = `${LANGUAGE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = next;
  }, []);

  const value = useMemo<UiPreferences>(() => ({ theme, setTheme, setLanguage, ...inLanguage(language) }), [theme, setTheme, setLanguage, language]);

  return <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>;
}

export function useUiPreferences() {
  return useContext(UiPreferencesContext);
}
