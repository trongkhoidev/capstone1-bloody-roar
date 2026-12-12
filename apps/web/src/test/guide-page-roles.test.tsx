import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import GuidePage from "../app/guide/page";

const { session } = vi.hoisted(() => ({ session: { user: null as { role: string } | null } }));
vi.mock("@/lib/server-session", () => ({ getServerUser: async () => session.user }));

it("hides the post a bounty button from admins", async () => {
  session.user = { role: "ADMIN" };
  render(await GuidePage());
  expect(screen.queryByRole("link", { name: "Post a bounty" })).toBeNull();
  expect(screen.getByRole("link", { name: "Browse bounties" })).toHaveAttribute("href", "/marketplace");
});

it.each([null, { role: "CLIENT" }, { role: "DEVELOPER" }])("shows the post a bounty button to %o", async (user) => {
  session.user = user;
  render(await GuidePage());
  expect(screen.getByRole("link", { name: "Post a bounty" })).toHaveAttribute("href", "/issues/create");
});

it("links every sidebar entry to a section on the page", async () => {
  session.user = null;
  const { container } = render(await GuidePage());
  const links = screen.getByRole("navigation", { name: "Guide sections" }).querySelectorAll("a");
  expect(links.length).toBeGreaterThan(8);
  for (const link of links) expect(container.querySelector(link.getAttribute("href") ?? "")).not.toBeNull();
});

it("illustrates posting a bounty and submitting work", async () => {
  session.user = null;
  render(await GuidePage());
  expect(screen.getAllByRole("figure").length).toBeGreaterThanOrEqual(4);
  expect(screen.getByRole("figure", { name: /post a bounty form/i })).toBeInTheDocument();
  expect(screen.getByRole("figure", { name: /submit your delivery/i })).toBeInTheDocument();
});

it("shows an icon on every sidebar entry and group", async () => {
  session.user = null;
  render(await GuidePage());
  const nav = screen.getByRole("navigation", { name: "Guide sections" });
  for (const link of nav.querySelectorAll("a")) expect(link.querySelector("svg")).not.toBeNull();
  for (const group of ["Start here", "When you post", "When you solve", "Reference"]) expect(within(nav).getByText(group).querySelector("svg")).not.toBeNull();
});

it("orders the base check before approval and requires a patch file when tests run", async () => {
  session.user = null;
  const { container } = render(await GuidePage());
  const steps = [...container.querySelectorAll("#source-checks li b")].map((step) => step.textContent);
  const base = steps.indexOf("Run the base check");
  const approve = steps.indexOf("Approve the criteria");
  expect(base).toBeGreaterThan(-1);
  expect(approve).toBeGreaterThan(base);
  expect(container.querySelector("#source-checks")?.textContent).not.toMatch(/runs the approved tests/i);
  expect(container.querySelector("#submit-work")?.textContent).toMatch(/\.patch or \.diff file is required/i);
});
