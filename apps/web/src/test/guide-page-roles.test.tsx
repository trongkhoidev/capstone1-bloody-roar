import { render, screen } from "@testing-library/react";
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
