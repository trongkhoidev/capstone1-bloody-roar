import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CredentialList } from "@/components/profile/profile-credentials";

vi.mock("@/lib/ui-preferences", () => ({ useUiPreferences: () => ({ theme: "light", t: (key: string) => key }) }));

const base = { kind: "CERTIFICATE", title: "AWS Developer", issuer: "Amazon" } as const;

describe("credential review status on the profile", () => {
  it("marks an uploaded certificate as pending review", () => {
    render(<CredentialList credentials={[{ ...base, id: "c1", status: "PENDING" }]} />);
    expect(screen.getByText("credentialPending")).toBeTruthy();
  });

  it("shows the admin's reason on a rejected certificate", () => {
    render(<CredentialList credentials={[{ ...base, id: "c2", status: "REJECTED", rejectReason: "The name does not match." }]} />);
    expect(screen.getByText("credentialRejected")).toBeTruthy();
    expect(screen.getByText("credentialRejectReason: The name does not match.")).toBeTruthy();
  });

  it("hides the reason line when the credential is not rejected", () => {
    render(<CredentialList credentials={[{ ...base, id: "c3", status: "VERIFIED", rejectReason: "stale" }]} />);
    expect(screen.queryByText(/credentialRejectReason/)).toBeNull();
  });
});
