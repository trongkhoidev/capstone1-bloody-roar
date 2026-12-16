import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProfileView } from "@/components/profile/profile-view";
import { GraphQLRequestError } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";

const { request, upload } = vi.hoisted(() => ({ request: vi.fn(), upload: vi.fn() }));
vi.mock("@/lib/upload", () => ({ uploadFile: upload }));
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

  it("shows the save bar only while the form has unsaved changes", async () => {
    const user = { id: "dirty", role: "DEVELOPER", walletAddress: "0x123", reputationScore: 0, completedTaskCount: 0 };
    useAuthStore.setState({ user: user as never, status: "authenticated" });
    request.mockReset();
    request.mockResolvedValueOnce({ me: { ...user, name: "Ann", skills: [], attestations: [], profileScore: 0, credentials: [] } })
      .mockResolvedValueOnce({ updateProfile: { ...user, name: "Bob", skills: [] } });
    render(<ProfileView />);
    const name = await screen.findByDisplayValue("Ann");
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /saveProfile/ })).toBeNull();

    fireEvent.change(name, { target: { value: "Bob" } });
    expect(screen.getByText("1 unsaved change")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(name).toHaveValue("Ann");
    expect(screen.getByText("All changes saved")).toBeInTheDocument();

    fireEvent.change(name, { target: { value: "Bob" } });
    fireEvent.click(screen.getByRole("button", { name: /saveProfile/ }));
    expect(await screen.findByText(/Profile saved ·/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /saveProfile/ })).toBeNull();
  });

  it("copies the wallet from the header and shows only the profile and credentials tabs", async () => {
    const user = { id: "copy", role: "DEVELOPER", walletAddress: "0xabcdef0123456789", reputationScore: 0, completedTaskCount: 0 };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    useAuthStore.setState({ user: user as never, status: "authenticated" });
    request.mockReset();
    request.mockResolvedValueOnce({ me: { ...user, skills: [], attestations: [], profileScore: 0, credentials: [] } });
    render(<ProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Copy wallet address" }));
    expect(writeText).toHaveBeenCalledWith("0xabcdef0123456789");
    expect(await screen.findByRole("button", { name: "Wallet address copied" })).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Profile", "Credentials"]);
  });

  it("picks the display label from two radio cards", async () => {
    const user = { id: "label", role: "DEVELOPER", walletAddress: "0x123", reputationScore: 0, completedTaskCount: 0 };
    useAuthStore.setState({ user: user as never, status: "authenticated" });
    request.mockReset();
    request.mockResolvedValueOnce({ me: { ...user, skills: [], attestations: [], profileScore: 0, credentials: [] } })
      .mockResolvedValueOnce({ updateProfile: { ...user, role: "CLIENT", skills: [] } });
    render(<ProfileView />);
    const client = await screen.findByRole("radio", { name: /Client/ });
    expect(screen.getByRole("radio", { name: /Developer/ })).toBeChecked();
    fireEvent.click(client);
    expect(client).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: /saveProfile/ }));
    await screen.findByText(/Profile saved ·/);
    expect(request).toHaveBeenLastCalledWith(expect.stringContaining("mutation UpdateProfile"), { input: expect.objectContaining({ role: "CLIENT" }) });
  });

  it("explains the credential score and adapts the form to the credential type", async () => {
    const user = { id: "score", role: "DEVELOPER", walletAddress: "0x123", reputationScore: 0, completedTaskCount: 0 };
    const row = { kind: "CERTIFICATION", issuer: "AWS", evidenceUrl: null };
    useAuthStore.setState({ user: user as never, status: "authenticated" });
    request.mockReset();
    request.mockResolvedValueOnce({ me: { ...user, skills: [], attestations: [], profileScore: 0.1, credentials: [
      { ...row, id: "ok", title: "AWS Developer", status: "VERIFIED" },
      { ...row, id: "no", title: "Hackathon", status: "REJECTED" },
    ] } });
    render(<ProfileView />);
    fireEvent.click(await screen.findByRole("tab", { name: /Credentials/ }));
    expect(screen.getByText("How your profile score is built")).toBeInTheDocument();
    expect(screen.getByText("1 counted of 2")).toBeInTheDocument();
    expect(within(screen.getByText("AWS Developer").closest("li")!).getByText("+0.10")).toBeInTheDocument();
    expect(within(screen.getByText("Hackathon").closest("li")!).getByText("0.00")).toBeInTheDocument();
    expect(screen.getByLabelText("credentialTitle")).toHaveAttribute("placeholder", "e.g. Blockchain Basics course");
    fireEvent.click(screen.getByRole("radio", { name: "credentialExperience" }));
    expect(screen.getByLabelText("credentialTitle")).toHaveAttribute("placeholder", "e.g. Frontend Developer Intern");
    expect(screen.getByLabelText("credentialIssuer")).toHaveAttribute("placeholder", "Employer");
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
    fireEvent.click(await screen.findByRole("tab", { name: /Credentials/ }));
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
    expect(screen.getAllByText("0.10")).not.toHaveLength(0);
    expect(request).toHaveBeenCalledTimes(2);
    for (const field of [title, issuer]) {
      expect(field).toHaveValue("");
      expect(field.matches(":placeholder-shown")).toBe(true);
    }

    fireEvent.click(screen.getByRole("button", { name: "credentialDelete" }));
    await waitFor(() => expect(screen.queryByText(credential.title)).toBeNull());
    expect(screen.getAllByText("0.00")).not.toHaveLength(0);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("keeps edits typed while a save is in flight", async () => {
    const user = { id: "inflight", role: "DEVELOPER", walletAddress: "0x123", reputationScore: 0, completedTaskCount: 0 };
    useAuthStore.setState({ user: user as never, status: "authenticated" });
    let finish: (value: unknown) => void = () => undefined;
    request.mockReset();
    request.mockResolvedValueOnce({ me: { ...user, name: "Ann", skills: [], attestations: [], profileScore: 0, credentials: [] } })
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    render(<ProfileView />);
    const name = await screen.findByDisplayValue("Ann");
    fireEvent.change(name, { target: { value: "Bob" } });
    fireEvent.click(screen.getByRole("button", { name: /saveProfile/ }));
    fireEvent.change(name, { target: { value: "Bobby" } });
    await act(async () => finish({ updateProfile: { ...user, name: "Bob", skills: [] } }));
    expect(name).toHaveValue("Bobby");
    expect(screen.getByText("1 unsaved change")).toBeInTheDocument();
  });

  it("drops an evidence upload that finishes after switching to another credential", async () => {
    const user = { id: "switch", role: "DEVELOPER", walletAddress: "0x123", reputationScore: 0, completedTaskCount: 0 };
    const row = (id: string, title: string) => ({ id, title, issuer: "Org", kind: "CERTIFICATE", status: "SELF_REPORTED", evidenceUrl: null, evidenceFile: null });
    useAuthStore.setState({ user: user as never, status: "authenticated" });
    let finish: (value: unknown) => void = () => undefined;
    request.mockReset();
    request.mockResolvedValueOnce({ me: { ...user, skills: [], attestations: [], profileScore: 0.2, credentials: [row("a", "Cred A"), row("b", "Cred B")] } });
    upload.mockReset();
    upload.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    render(<ProfileView />);
    fireEvent.click(await screen.findByRole("tab", { name: /Credentials/ }));
    fireEvent.click(within((await screen.findByText("Cred A")).closest("li")!).getByRole("button", { name: "credentialEdit" }));
    fireEvent.change(screen.getByLabelText(/PDF, PNG or JPG/), { target: { files: [new File(["x"], "a.pdf", { type: "application/pdf" })] } });
    fireEvent.click(within(screen.getByText("Cred B").closest("li")!).getByRole("button", { name: "credentialEdit" }));
    await act(async () => finish({ attachmentId: "att-a", sha256: "f".repeat(64), fileUrl: "/api/uploads?key=a" }));
    expect(screen.getByLabelText("credentialTitle")).toHaveValue("Cred B");
    expect(screen.queryByText(/a\.pdf/)).toBeNull();
  });
});
