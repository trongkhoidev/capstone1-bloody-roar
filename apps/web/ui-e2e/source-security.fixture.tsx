import React from "react";
import { createRoot } from "react-dom/client";
import { SourcePanel } from "../src/components/issues/source-panel";
import { UiPreferencesProvider } from "../src/lib/ui-preferences";
import "../src/styles/claude-design.css";
function Fixture() {
  return <UiPreferencesProvider><main className="br" style={{ maxWidth: 800, margin: "auto", padding: 16 }}><label>Bounty scope<textarea aria-label="Bounty scope" /></label><SourcePanel issueId="security-fixture" editable /></main></UiPreferencesProvider>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
