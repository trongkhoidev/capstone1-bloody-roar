import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileCredentials, type ProfileCredential } from "@/components/profile/profile-credentials";

const { request, upload } = vi.hoisted(() => ({ request: vi.fn(), upload: vi.fn() }));
vi.mock("@/lib/graphql-client", async (importOriginal) => ({ ...(await importOriginal<object>()), graphqlRequest: request }));
vi.mock("@/lib/upload", () => ({ uploadFile: upload }));
vi.mock("@/lib/ui-preferences", () => ({ useUiPreferences: () => ({ theme: "light", t: (key: string) => key }) }));

const pdf = (size = 1200) => new File([new Uint8Array(size)], "cert.pdf", { type: "application/pdf" });
const fill = (title = "AWS Developer") => {
  fireEvent.change(screen.getByLabelText("credentialTitle"), { target: { value: title } });
  fireEvent.change(screen.getByLabelText("credentialIssuer"), { target: { value: "Amazon" } });
};

beforeEach(() => {
  request.mockReset();
  upload.mockReset();
});

describe("certificate file on a credential", () => {
  it("uploads the chosen file, sends it for review and shows it as pending", async () => {
    const onScoreChange = vi.fn();
    upload.mockResolvedValue({ attachmentId: "att-1", sha256: "a".repeat(64), fileUrl: "/api/uploads?key=u%2Fcert.pdf" });
    request.mockResolvedValue({ submitCredential: {
      credential: { id: "c1", kind: "CERTIFICATE", title: "AWS Developer", issuer: "Amazon", status: "PENDING", fileName: "cert.pdf", fileUrl: "/api/uploads?key=u%2Fcert.pdf" },
      profileScore: 0,
    } });
    render(<ProfileCredentials initialCredentials={[]} onScoreChange={onScoreChange} />);
    fill();
    const file = pdf();
    fireEvent.change(screen.getByLabelText("credentialFile"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: /credentialAdd/ }));

    await screen.findByText("credentialPending");
    expect(upload).toHaveBeenCalledWith(file, "CREDENTIAL");
    expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation SubmitCredential"), expect.objectContaining({ fileId: "att-1", title: "AWS Developer" }));
    expect(screen.getByRole("link", { name: /cert.pdf/ })).toHaveAttribute("href", "/api/uploads?key=u%2Fcert.pdf");
    expect(onScoreChange).toHaveBeenCalledWith(0);
  });

  it("keeps a credential without a file self-reported", async () => {
    request.mockResolvedValue({ submitCredential: {
      credential: { id: "c1", kind: "CERTIFICATE", title: "AWS Developer", issuer: "Amazon", status: "SELF_REPORTED" }, profileScore: 0.1,
    } });
    render(<ProfileCredentials initialCredentials={[]} onScoreChange={vi.fn()} />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: /credentialAdd/ }));
    await screen.findByText("credentialSelfReported");
    expect(upload).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation SubmitCredential"), expect.objectContaining({ fileId: null }));
  });

  it("refuses a file over 5 MB before uploading it", async () => {
    render(<ProfileCredentials initialCredentials={[]} onScoreChange={vi.fn()} />);
    fill();
    fireEvent.change(screen.getByLabelText("credentialFile"), { target: { files: [pdf(5 * 1024 * 1024 + 1)] } });
    fireEvent.click(screen.getByRole("button", { name: /credentialAdd/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("credentialFileInvalid");
    expect(upload).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("shows why a certificate was rejected and sends a replacement file back to review", async () => {
    const rejected: ProfileCredential = {
      id: "c1", kind: "CERTIFICATE", title: "AWS Developer", issuer: "Amazon", status: "REJECTED",
      rejectReason: "The name does not match.", fileName: "cert.pdf", fileUrl: "/api/uploads?key=u%2Fcert.pdf",
    };
    upload.mockResolvedValue({ attachmentId: "att-2", sha256: "b".repeat(64), fileUrl: "/api/uploads?key=u%2Fcert-v2.pdf" });
    request.mockResolvedValue({ updateCredential: { ...rejected, status: "PENDING", rejectReason: null, fileName: "cert-v2.pdf" } });
    render(<ProfileCredentials initialCredentials={[rejected]} onScoreChange={vi.fn()} />);
    expect(screen.getByText(/The name does not match\./)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /credentialEdit/ }));
    fireEvent.change(screen.getByLabelText("credentialFile"), { target: { files: [new File(["v2"], "cert-v2.pdf", { type: "application/pdf" })] } });
    fireEvent.click(screen.getByRole("button", { name: /credentialSave/ }));

    await screen.findByText("credentialPending");
    expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation UpdateCredential"), expect.objectContaining({ id: "c1", fileId: "att-2" }));
    await waitFor(() => expect(screen.queryByText(/The name does not match\./)).toBeNull());
  });
});

it("refreshes the profile score after an edit sends a verified certificate back to review", async () => {
  const verified: ProfileCredential = { id: "c1", kind: "CERTIFICATE", title: "AWS Developer", issuer: "Amazon", status: "VERIFIED", fileName: "cert.pdf" };
  const onScoreChange = vi.fn();
  request.mockImplementation(async (query: string) => query.includes("query ProfileScore")
    ? { me: { profileScore: 0 } }
    : { updateCredential: { ...verified, title: "AWS Architect", status: "PENDING" } });
  render(<ProfileCredentials initialCredentials={[verified]} onScoreChange={onScoreChange} />);
  fireEvent.click(screen.getByRole("button", { name: /credentialEdit/ }));
  fireEvent.change(screen.getByLabelText("credentialTitle"), { target: { value: "AWS Architect" } });
  fireEvent.click(screen.getByRole("button", { name: /credentialSave/ }));
  await screen.findByText("credentialPending");
  await waitFor(() => expect(onScoreChange).toHaveBeenCalledWith(0));
});
