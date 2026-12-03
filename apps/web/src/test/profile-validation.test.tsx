import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProfileView } from "@/components/profile/profile-view";
import { GraphQLRequestError } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/lib/graphql-client", async (importOriginal) => ({ ...(await importOriginal<object>()), graphqlRequest: request }));
vi.mock("@/lib/ui-preferences", () => ({ useUiPreferences: () => ({ language: "en", theme: "light", t: (key: string) => key }) }));

describe("profile validation", () => {
  it("shows the server field error without losing the entered value", async () => {
    const user = { id: "u", role: "DEVELOPER", walletAddress: "0x123", reputationScore: 0, completedTaskCount: 0 };
    useAuthStore.setState({ user: user as never, status: "authenticated" });
    request.mockImplementation(async (query: string) => {
      if (query.includes("MyProfile")) return { me: { ...user, skills: [], attestations: [], profileScore: 0, credentials: [] } };
      throw new GraphQLRequestError({ message: "invalid", extensions: { code: "BAD_USER_INPUT", details: { fieldErrors: { portfolioUrl: ["Portfolio URL must use HTTP or HTTPS"] } } } });
    });
    render(<ProfileView />);
    const portfolio = await screen.findByLabelText("Portfolio");
    fireEvent.change(portfolio, { target: { value: "ftp://example.com/site" } });
    fireEvent.click(screen.getByRole("button", { name: /saveProfile/ }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Portfolio URL must use HTTP or HTTPS"));
    expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation UpdateProfile"), {
      input: expect.objectContaining({ portfolioUrl: "ftp://example.com/site" }),
    });
    expect(portfolio).toHaveValue("ftp://example.com/site");
  });
  it("hides the previous profile and disables saving when the next account cannot load", async () => {
    const user = { id: "a", role: "DEVELOPER", walletAddress: "0x123", reputationScore: 0, completedTaskCount: 0 };
    useAuthStore.setState({ user: user as never, status: "authenticated" });
    request.mockResolvedValueOnce({ me: { ...user, name: "Account A", skills: [], attestations: [], profileScore: 0, credentials: [] } });
    render(<ProfileView />);
    await screen.findByDisplayValue("Account A");
    request.mockRejectedValueOnce(new Error("Profile unavailable"));
    act(() => useAuthStore.setState({ user: { ...user, id: "b", walletAddress: "0x456" } as never }));
    await screen.findByText("Profile unavailable");
    expect(screen.queryByDisplayValue("Account A")).toBeNull();
    expect(screen.queryByRole("button", { name: /saveProfile/ })).toBeNull();
  });

  it("keeps empty credential fields visually neutral and uses mutation responses for the score", async () => {
    const user = { id: "credentials", role: "DEVELOPER", walletAddress: "0x123", reputationScore: 0, completedTaskCount: 0 };
    const credential = { id: "cert", title: "Cloud Developer", issuer: "Example Academy", kind: "CERTIFICATE", status: "SELF_REPORTED", evidenceUrl: null };
    useAuthStore.setState({ user: user as never, status: "authenticated" });
    request.mockReset();
    request.mockResolvedValueOnce({ me: { ...user, skills: [], attestations: [], profileScore: 0, credentials: [] } })
      .mockResolvedValueOnce({ submitCredential: { credential, profileScore: 0.1 } })
      .mockResolvedValueOnce({ deleteCredential: { id: credential.id, profileScore: 0 } });

    render(<ProfileView />);
    const title = await screen.findByLabelText("credentialTitle");
    const issuer = screen.getByLabelText("credentialIssuer");
    for (const field of [title, issuer]) {
      expect(field).toBeRequired();
      expect(field.matches(":placeholder-shown")).toBe(true);
    }
    const add = screen.getByRole("button", { name: "credentialAdd" });
    fireEvent.click(add);
    expect(request).toHaveBeenCalledTimes(1);
    fireEvent.change(title, { target: { value: credential.title } });
    fireEvent.change(issuer, { target: { value: credential.issuer } });
    fireEvent.click(add);

    expect(await screen.findByText("credentialSelfReported")).toBeInTheDocument();
    expect(screen.getByText("0.1")).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(2);
    for (const field of [title, issuer]) {
      expect(field).toHaveValue("");
      expect(field.matches(":placeholder-shown")).toBe(true);
    }

    fireEvent.click(screen.getByRole("button", { name: "credentialDelete" }));
    await waitFor(() => expect(screen.queryByText(credential.title)).toBeNull());
    expect(screen.getByText("0.0")).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(3);
  });
});
