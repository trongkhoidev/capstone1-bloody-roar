import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminCredentials } from "@/components/admin/admin-credentials";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/lib/graphql-client", async (importOriginal) => ({ ...(await importOriginal<object>()), graphqlRequest: request }));
vi.mock("@/lib/ui-preferences", () => ({ useUiPreferences: () => ({ theme: "light", t: (key: string) => key }) }));

const pending = {
  id: "c1", kind: "CERTIFICATE", status: "PENDING", title: "AWS Developer", issuer: "Amazon", evidenceUrl: "https://example.com/badge",
  createdAt: "2026-12-12T08:00:00.000Z", developerId: "dev-1", developerName: "Linh", developerAddress: "0xabc",
  fileName: "cert.pdf", fileMime: "application/pdf", fileSha256: "a".repeat(64), fileUrl: "/api/uploads?key=dev-1%2Fcert.pdf",
};

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (query: string) => {
    if (query.includes("query AdminCredentials")) return { adminCredentials: [pending] };
    return { reviewCredential: { id: "c1", status: query.includes("VERIFIED") ? "VERIFIED" : "REJECTED" } };
  });
});

describe("admin credential review queue", () => {
  it("lists the pending certificate with its developer, file and checksum", async () => {
    render(<AdminCredentials />);
    expect(await screen.findByText("AWS Developer")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Linh/ })).toHaveAttribute("href", "/users/dev-1");
    expect(screen.getByRole("link", { name: /cert.pdf/ })).toHaveAttribute("href", "/api/uploads?key=dev-1%2Fcert.pdf");
    expect(screen.getByRole("link", { name: /credentialEvidence/ })).toHaveAttribute("href", "https://example.com/badge");
    expect(screen.getByText(/aaaaaaaaaaaa/)).toBeInTheDocument();
  });

  it("verifies a certificate and removes it from the queue", async () => {
    render(<AdminCredentials />);
    fireEvent.click(await screen.findByRole("button", { name: /credentialVerify/ }));
    await waitFor(() => expect(screen.queryByText("AWS Developer")).toBeNull());
    expect(request).toHaveBeenCalledWith(expect.stringContaining("reviewCredential"), { id: "c1", decision: "VERIFIED", reason: null });
  });

  it("asks for a reason before rejecting", async () => {
    render(<AdminCredentials />);
    const reject = await screen.findByRole("button", { name: /credentialReject/ });
    expect(reject).toBeDisabled();
    fireEvent.change(screen.getByLabelText("credentialRejectReasonLabel"), { target: { value: "Name does not match" } });
    fireEvent.click(reject);
    await waitFor(() => expect(screen.queryByText("AWS Developer")).toBeNull());
    expect(request).toHaveBeenCalledWith(expect.stringContaining("reviewCredential"), { id: "c1", decision: "REJECTED", reason: "Name does not match" });
  });

  it("says when nothing is waiting", async () => {
    request.mockResolvedValueOnce({ adminCredentials: [] });
    render(<AdminCredentials />);
    expect(await screen.findByText("noPendingCredentials")).toBeInTheDocument();
  });
});
