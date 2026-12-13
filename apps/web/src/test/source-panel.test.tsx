import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SourcePanel } from "../components/issues/source-panel";
import { useAuthStore } from "../lib/store/use-auth-store";

const { request, upload } = vi.hoisted(() => ({ request: vi.fn(), upload: vi.fn() }));
vi.mock("../lib/graphql-client", () => ({ graphqlRequest: request }));
vi.mock("../lib/upload", () => ({ uploadFile: upload }));

const repo = "https://github.com/owner/project";
const snapshot = { id: "s", attempt: 1, repoUrl: repo, ref: "feature/cart", status: "READY", framework: "VITEST", commitSha: "1234567890".repeat(4), affectedTestCount: 2, affectedRunCount: 1 };
beforeEach(() => {
  request.mockReset(); upload.mockReset();
  request.mockResolvedValue({ issueSource: null });
});
afterEach(() => { vi.useRealTimers(); });

it("shows the rejected archive path and that malware scanning did not run", async () => {
  const message = "The archive contains an unsafe link or special file: 'project/benchmarks/pyproject.toml' -> '../pyproject.toml\\n'. Replace it with a regular file.";
  request.mockResolvedValue({ issueSource: { ...snapshot, status: "FAILED", securityStatus: "BLOCKED", errorCode: "SECURITY_BLOCKED", error: message, securityReport: JSON.stringify({ issues: ["Archive extraction stopped before malware scanning."], findings: [{ kind: "unsafe_archive", severity: "CRITICAL", confidence: "HIGH", path: "project/benchmarks/pyproject.toml", message, action: "Replace the link with a regular file.", engine: "br-extractor", rule: "archive-structure", evidence: "[redacted]" }] }) } });
  render(<SourcePanel issueId="issue1" editable />);
  expect(await screen.findByRole("alert")).toHaveTextContent("project/benchmarks/pyproject.toml");
  expect(screen.getByText("Archive extraction stopped before malware scanning.")).toBeVisible();
});

it("uses the bounty repository and HEAD by default and saves once", async () => {
  request.mockResolvedValueOnce({ issueSource: null }).mockResolvedValue({ setIssueSource: { ...snapshot, status: "PENDING" } });
  const view = render(<SourcePanel issueId="issue1" editable />);
  view.rerender(<SourcePanel issueId="issue1" repository={repo} editable />);
  expect(screen.getByLabelText("Repository URL")).toHaveValue(repo);
  expect(screen.queryByLabelText("Branch or tag name")).toBeNull();
  const button = screen.getByRole("button", { name: "Prepare from GitHub" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button); fireEvent.click(button);
  await screen.findByText(/Waiting for a worker/);
  expect(request.mock.calls.filter(([q]) => q.includes("mutation")).map(([, vars]) => vars)).toEqual([{ id: "issue1", repo, ref: "HEAD", files: null, expectNone: true }]);
  expect(button).toBeEnabled();
});

it("uploads only the selected ZIP with one primary action", async () => {
  upload.mockResolvedValue({ attachmentId: "attachment1" });
  request.mockResolvedValueOnce({ issueSource: null }).mockResolvedValue({ setIssueSource: { ...snapshot, repoUrl: null, ref: null, archiveName: "source.zip" } });
  render(<SourcePanel issueId="issue1" repository={repo} editable />);
  fireEvent.click(await screen.findByRole("radio", { name: "Archive / files" }));
  expect(screen.queryByLabelText("Repository URL")).toBeNull();
  expect(screen.getByRole("button", { name: "Prepare uploaded source" })).toHaveAccessibleDescription("Choose ZIP, RAR, 7Z, TAR, TAR.GZ or up to 20 source files (50 MiB total)");
  fireEvent.change(screen.getByLabelText("Source archive or files"), { target: { files: [new File(["source"], "source.zip", { type: "application/zip" })] } });
  const button = screen.getByRole("button", { name: "Prepare uploaded source" });
  await waitFor(() => expect(button).toBeEnabled());
  expect(screen.queryByText("Choose ZIP, RAR, 7Z, TAR, TAR.GZ or up to 20 source files (50 MiB total)")).toBeNull();
  fireEvent.click(button);
  expect(button.querySelector(".animate-spin")).toBeInTheDocument();
  await screen.findByText("Source ready");
  expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation SetSource"), { id: "issue1", repo: null, ref: null, files: ["attachment1"], expectNone: true });
  expect(screen.getByText(/source\.zip · vitest/)).toBeVisible();
});

it("keeps invalid input for correction and never sends it", async () => {
  render(<SourcePanel issueId="issue1" repository={repo + "/tree/feature/cart"} editable />);
  const button = screen.getByRole("button", { name: "Prepare from GitHub" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(screen.getByRole("alert")).toHaveTextContent(/enter the branch or tag separately/i);
  const input = screen.getByLabelText("Repository URL");
  expect(input).toHaveValue(repo + "/tree/feature/cart");
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: repo } });
  fireEvent.click(screen.getByLabelText("Another branch or tag"));
  fireEvent.change(screen.getByLabelText("Branch or tag name"), { target: { value: "feature/*" } });
  fireEvent.click(button);
  expect(screen.getByRole("alert")).toHaveTextContent(/valid branch or tag/);
  expect(request.mock.calls.some(([query]) => query.includes("mutation"))).toBe(false);
});

it("restores the requested ref and shows full SHA and impact before replacing a source", async () => {
  request.mockResolvedValue({ issueSource: snapshot });
  render(<SourcePanel issueId="issue1" editable repository="https://github.com/other/repo" />);
  await screen.findByText("Source ready");
  expect(screen.getByLabelText("Branch or tag name")).toHaveValue("feature/cart");
  expect(screen.getByLabelText("Repository URL")).toHaveValue(repo);
  fireEvent.click(screen.getByText("Full commit SHA"));
  expect(screen.getByText(snapshot.commitSha)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Replace source" }));
  expect(screen.getByText(/2 approved tests.*1 active run/)).toBeVisible();
  expect(request.mock.calls.some(([query]) => query.includes("mutation"))).toBe(false);
  request.mockResolvedValueOnce({ setIssueSource: { ...snapshot, status: "PENDING" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm replacement" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation SetSource"), { id: "issue1", repo, ref: "feature/cart", files: null, expectedId: "s", expectedAttempt: 1 }));
});

it("shows first-load failure, retries the query and clears the warning on success", async () => {
  request.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ issueSource: snapshot });
  render(<SourcePanel issueId="issue1" editable />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not refresh source status");
  fireEvent.click(screen.getByRole("button", { name: "Check status" }));
  await screen.findByText("Source ready");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(request.mock.calls.every(([q]) => q.includes("query Source"))).toBe(true);
});

it.each(["PENDING", "PROCESSING"])("keeps %s on a poll error, checks visibility, coalesces polls and stops at READY", async (status) => {
  vi.useFakeTimers();
  const old = new Date(Date.now() - 190_000).toISOString();
  let finish!: (value: unknown) => void;
  request.mockResolvedValueOnce({ issueSource: { ...snapshot, status, updatedAt: old, requestedAt: old } })
    .mockRejectedValueOnce(new Error("offline")).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<SourcePanel issueId="issue1" editable />);
  await act(async () => {});
  expect(screen.getByText(/longer than usual/)).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByText(/Could not refresh source status/)).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(status === "PENDING" ? /Waiting for a worker/ : /Checking source/);
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  await act(() => vi.advanceTimersByTimeAsync(15000));
  expect(request).toHaveBeenCalledTimes(3);
  await act(async () => { finish({ issueSource: snapshot }); });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("Source ready");
  await act(() => vi.advanceTimersByTimeAsync(15000));
  expect(request).toHaveBeenCalledTimes(3);
});

it("discards late reads when the issue or viewer changes", async () => {
  let finish!: (value: unknown) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue({ issueSource: snapshot });
  const view = render(<SourcePanel issueId="old" editable />);
  view.rerender(<SourcePanel issueId="new" editable />);
  await screen.findByText("Source ready");
  await act(async () => { finish({ issueSource: { ...snapshot, status: "PENDING" } }); });
  expect(screen.getByRole("status")).toHaveTextContent("Source ready");
  request.mockResolvedValue({ issueSource: null });
  const original = useAuthStore.getState().user;
  await act(async () => { useAuthStore.setState({ user: { id: "viewer" } as NonNullable<typeof original> }); });
  await waitFor(() => expect(screen.queryByText(snapshot.commitSha)).toBeNull());
  await act(async () => { useAuthStore.setState({ user: original }); });
});

it("uses the failed attempt for retry and hides edit actions from readers", async () => {
  const failed = { ...snapshot, status: "FAILED", attempt: 2, errorCode: "TIMEOUT", canRetry: true };
  request.mockResolvedValue({ issueSource: failed });
  const view = render(<SourcePanel issueId="i" editable />);
  const retry = await screen.findByRole("button", { name: "Retry preparation" });
  request.mockResolvedValueOnce({ retryIssueSource: { ...snapshot, status: "PENDING", attempt: 3 } });
  fireEvent.click(retry);
  await screen.findByText(/Waiting for a worker/);
  expect(request).toHaveBeenCalledWith(expect.stringContaining("retryIssueSource"), { issueId: "i", id: "s", attempt: 2 });
  view.rerender(<SourcePanel issueId="i" editable={false} />);
  expect(screen.queryByRole("button", { name: "Replace source" })).toBeNull();
});

it("ignores a late status query after replacing the source in the same issue", async () => {
  let finish!: (value: unknown) => void;
  request.mockResolvedValueOnce({ issueSource: snapshot }).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ setIssueSource: { ...snapshot, attempt: 2, status: "PENDING" } });
  render(<SourcePanel issueId="i" editable />);
  await screen.findByText("Source ready");
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  fireEvent.click(screen.getByRole("button", { name: "Replace source" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm replacement" }));
  await screen.findByText("Waiting for a worker");
  await act(async () => { finish({ issueSource: snapshot }); });
  expect(screen.getByRole("status")).toHaveTextContent("Waiting for a worker");
});

it.each([
  ["AMBIGUOUS_REF", /refs\/heads\/name.*refs\/tags\/name/, "Branch or tag name"],
  ["REPO_UNAVAILABLE", /public repository could not be accessed/, "Repository URL"],
  ["REF_NOT_FOUND", /Branch or tag not found/, "Branch or tag name"],
  ["ZIP_CHECKSUM", /source checksum did not match/, null],
  ["ZIP_LIMIT", /source exceeds the expanded limits/, null],
  ["ZIP_INVALID", /unsupported structure/, null],
  ["FRAMEWORK", /security checks do not require one/, null],
  ["UNKNOWN", /Support reference/, null],
] as const)("explains %s and focuses the field needing correction", async (errorCode, expected, label) => {
  request.mockResolvedValue({ issueSource: { ...snapshot, repoUrl: errorCode.startsWith("ZIP") ? null : repo, status: "FAILED", errorCode, canRetry: false } });
  render(<SourcePanel issueId="i" editable />);
  expect(await screen.findByRole("alert")).toHaveTextContent(expected);
  expect(screen.queryByRole("button", { name: "Retry preparation" })).toBeNull();
  if (label) expect(screen.getByLabelText(label)).toHaveFocus();
});

it("reports the source only after it loads so a remount cannot reset the parent", async () => {
  request.mockResolvedValue({ issueSource: snapshot });
  const onSourceChange = vi.fn();
  render(<SourcePanel issueId="issue1" editable onSourceChange={onSourceChange} />);
  await screen.findByText("Source ready");
  expect(onSourceChange.mock.calls).toEqual([[snapshot]]);
});

it("shows redacted warning evidence and acknowledges the displayed report version", async () => {
  const report = { version: "report-v1", complete: true, findings: [{ kind: "secret", severity: "HIGH", confidence: "HIGH", path: "settings.ts", line: 2, rule: "credential-literal", engine: "br-static", message: "Possible credential", action: "Rotate real keys", evidence: "[redacted]" }], issues: [] };
  request.mockResolvedValueOnce({ issueSource: { ...snapshot, status: "FAILED", securityStatus: "WARNING", securityReport: JSON.stringify(report) } }).mockResolvedValue({ acknowledgeSourceWarnings: { ...snapshot, status: "PENDING", securityStatus: "WARNING" } });
  render(<SourcePanel issueId="issue1" editable />);
  expect(await screen.findByText("Security warnings")).toBeInTheDocument();
  expect(screen.getByText("settings.ts:2")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "I understand — share this source" }));
  await waitFor(() => expect(request.mock.calls.some(([q, vars]) => q.includes("acknowledgeSourceWarnings") && vars.version === "report-v1" && vars.attempt === 1)).toBe(true));
});

it.each(["BLOCKED", "INCOMPLETE"])("offers no owner override for %s and keeps repository editing available", async securityStatus => {
  request.mockResolvedValue({ issueSource: { ...snapshot, status: "FAILED", securityStatus, canRetry: securityStatus === "INCOMPLETE", errorCode: `SECURITY_${securityStatus}` } });
  render(<SourcePanel issueId="issue1" editable />);
  await screen.findByText(securityStatus === "BLOCKED" ? "Source blocked — replace the source" : "Security checks incomplete");
  expect(screen.queryByRole("button", { name: "I understand — share this source" })).toBeNull();
  expect(screen.getByLabelText("Repository URL")).toBeEnabled();
  if (securityStatus === "INCOMPLETE") expect(screen.getByRole("button", { name: "Retry preparation" })).toBeEnabled();
});
