import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import GuidePage from "../app/guide/page";

const { session } = vi.hoisted(() => ({ session: { user: null as { role: string } | null } }));
vi.mock("@/lib/server-session", () => ({ getServerUser: async () => session.user }));

it("hides the post a bounty button from admins", async () => {
  session.user = { role: "ADMIN" };
  render(await GuidePage());
  expect(screen.queryByRole("link", { name: "Post a bounty" })).toBeNull();
  for (const link of screen.getAllByRole("link", { name: "Browse bounties" })) expect(link).toHaveAttribute("href", "/marketplace");
});

it.each([null, { role: "CLIENT" }, { role: "DEVELOPER" }])("shows the post a bounty button to %o", async (user) => {
  session.user = user;
  render(await GuidePage());
  const links = screen.getAllByRole("link", { name: "Post a bounty" });
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) expect(link).toHaveAttribute("href", "/issues/create");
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
  expect(screen.getByRole("figure", { name: /step 1 of post a bounty/i })).toBeInTheDocument();
  expect(screen.getByRole("figure", { name: /submit your delivery/i })).toBeInTheDocument();
});

it("shows an icon on every sidebar entry and group", async () => {
  session.user = null;
  render(await GuidePage());
  const nav = screen.getByRole("navigation", { name: "Guide sections" });
  for (const link of nav.querySelectorAll("a")) expect(link.querySelector("svg")).not.toBeNull();
  for (const group of ["Start here", "When you post", "When you solve", "Reference"]) expect(within(nav).getByText(group).querySelector("svg")).not.toBeNull();
});

it("describes the current checks flow and the approval rule before selecting", async () => {
  session.user = null;
  const { container } = render(await GuidePage());
  const steps = [...container.querySelectorAll("#source-checks [data-step] > div > b")].map((step) => step.textContent);
  expect(steps).toEqual(["Add the source", "Generate tests", "Confirm the list", "Approve the tests"]);
  expect(container.querySelector("#source-checks")?.textContent).toMatch(/at least one approved criterion before you can select a developer/i);
  expect(container.querySelector("#submit-work")?.textContent).toMatch(/\.patch or \.diff file is required/i);
  expect(container.querySelector("#account")?.textContent).toMatch(/Continue with MetaMask/);
});

it("lights up the matching part of a figure when a step is hovered", async () => {
  session.user = null;
  const { container } = render(await GuidePage());
  const section = container.querySelector("#source-checks")!;
  const step = section.querySelector<HTMLElement>('[data-step="3"]')!;
  fireEvent.pointerOver(step);
  expect(section.hasAttribute("data-lit")).toBe(true);
  expect(section.querySelector('.g-spot[data-pin="3"]')).toHaveClass("g-lit");
  expect(section.querySelector('.g-spot[data-pin="2"]')).not.toHaveClass("g-lit");
  fireEvent.pointerOver(section.querySelector("h2")!);
  expect(section.hasAttribute("data-lit")).toBe(false);
  for (const id of ["post-a-bounty", "source-checks", "select-fund", "submit-work"]) {
    const scope = container.querySelector(`#${id}`)!;
    for (const item of scope.querySelectorAll("[data-step]")) expect(scope.querySelector(`.g-spot[data-pin="${item.getAttribute("data-step")}"]`)).not.toBeNull();
  }
});
