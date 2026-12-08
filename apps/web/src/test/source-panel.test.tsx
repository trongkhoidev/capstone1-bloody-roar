import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SourcePanel } from "../components/issues/source-panel";

const { request, upload } = vi.hoisted(() => ({ request: vi.fn(), upload: vi.fn() }));
vi.mock("../lib/graphql-client", () => ({ graphqlRequest: request }));
vi.mock("../lib/upload", () => ({ uploadFile: upload }));

beforeEach(() => {
  request.mockReset(); upload.mockReset();
  request.mockImplementation(async (query: string) => query.includes("query Source")
    ? { issueSource: null }
    : { setIssueSource: { status: "READY", framework: null, repoUrl: null, ref: null, commitSha: null, error: null } });
});

it("uses the bounty repository without asking for it again", async () => {
  const repository = "https://github.com/owner/project";
  const view = render(<SourcePanel issueId="issue1" editable />);
  const github = await screen.findByRole("button", { name: "Prepare from GitHub" });
  view.rerender(<SourcePanel issueId="issue1" repository={repository} editable />);
  expect(screen.getByLabelText("Repository URL")).toHaveValue(repository);
  fireEvent.click(github);
  expect(github.querySelector(".animate-spin")).toBeInTheDocument();
  expect(screen.getByLabelText("Choose and upload ZIP").closest("label")?.querySelector(".animate-spin")).not.toBeInTheDocument();
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation SetSource"), { id: "issue1", repo: repository, ref: "HEAD", file: null }));
});

it("uploads a ZIP as the alternative source", async () => {
  upload.mockResolvedValue({ attachmentId: "attachment1" });
  const source = { status: "READY", archiveName: "source.zip", framework: null, repoUrl: null, ref: null, commitSha: null, error: null };
  request.mockResolvedValueOnce({ issueSource: null }).mockResolvedValueOnce({ setIssueSource: source }).mockResolvedValue({ issueSource: source });
  render(<SourcePanel issueId="issue1" repository="https://github.com/owner/project" editable />);
  const github = await screen.findByRole("button", { name: "Prepare from GitHub" });
  const input = screen.getByLabelText("Choose and upload ZIP");
  fireEvent.change(input, { target: { files: [new File(["source"], "source.zip", { type: "application/zip" })] } });
  expect(input.closest("label")?.querySelector(".animate-spin")).toBeInTheDocument();
  expect(github.querySelector(".animate-spin")).not.toBeInTheDocument();
  expect(github).toBeDisabled();
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation SetSource"), { id: "issue1", repo: null, ref: null, file: "attachment1" }));
  const fileName = await screen.findByText("source.zip");
  expect(screen.getByRole("heading", { name: "Or upload a ZIP" }).parentElement).toContainElement(fileName);
  expect(input).toBeEnabled();
  expect(input.closest("label")?.querySelector(".animate-spin")).not.toBeInTheDocument();
});

it("explains an incomplete GitHub repository URL before sending it", async () => {
  render(<SourcePanel issueId="issue1" repository="https://github.com/bloody-roar" editable />);
  fireEvent.click(await screen.findByRole("button", { name: "Prepare from GitHub" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Enter a full repository URL, such as https://github.com/owner/repo");
  expect(request.mock.calls.some(([query]) => typeof query === "string" && query.includes("mutation SetSource"))).toBe(false);
  fireEvent.change(screen.getByLabelText("Repository URL"), { target: { value: "https://github.com/bloody-roar/project" } });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Prepare from GitHub" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation SetSource"), { id: "issue1", repo: "https://github.com/bloody-roar/project", ref: "HEAD", file: null }));
});

it("says when a pending source takes longer than usual, with the wait time", async () => {
  const pending = (seconds: number) => ({ status: "PENDING", updatedAt: new Date(Date.now() - seconds * 1000).toISOString(), framework: null, repoUrl: null, ref: null, commitSha: null, error: null });
  request.mockResolvedValue({ issueSource: pending(30) });
  const { unmount } = render(<SourcePanel issueId="issue1" editable />);
  await screen.findByText(/Status: PENDING/);
  expect(screen.queryByText(/taking longer than usual/)).not.toBeInTheDocument();
  unmount();
  request.mockResolvedValue({ issueSource: pending(190) });
  render(<SourcePanel issueId="issue1" editable />);
  expect(await screen.findByText(/Preparing the source is taking longer than usual/)).toHaveTextContent("Waiting for 3 min");
});
