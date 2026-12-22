import { useUiPreferences } from "@/lib/ui-preferences";

export function ChecksDetailToggle() {
  const { t, detailedChecks, setDetailedChecks } = useUiPreferences();
  return (
    <div className="seg" role="group" aria-label={t("How much detail to show")}>
      <button type="button" className={detailedChecks ? "" : "on"} aria-pressed={!detailedChecks} onClick={() => setDetailedChecks(false)}>{t("Simple")}</button>
      <button type="button" className={detailedChecks ? "on" : ""} aria-pressed={detailedChecks} onClick={() => setDetailedChecks(true)}>{t("Detailed")}</button>
    </div>
  );
}
