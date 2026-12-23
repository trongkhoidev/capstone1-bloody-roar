import { describe, expect, it } from "vitest";
import { errorMessage } from "@/lib/error-messages";
import { GraphQLRequestError } from "@/lib/graphql-client";

const gql = (code: string, message = "raw backend text") => new GraphQLRequestError({ message, extensions: { code } } as never);

describe("errorMessage", () => {
  it("turns a known backend code into a plain sentence", () => {
    expect(errorMessage(gql("INSUFFICIENT_BALANCE"), "Could not fund the escrow.")).toBe("Your wallet doesn't hold enough tokens for this deposit.");
  });

  it("keeps the server's own sentence for a code that is not mapped", () => {
    expect(errorMessage(gql("CONFLICT", "This bounty already has a review"), "Could not save the review.")).toBe("This bounty already has a review");
    expect(errorMessage(gql("DELIVERY_DEADLINE_INVALID", "The delivery deadline must be more than 72 hours away and within 180 days"), "Could not select developer.")).toBe("The delivery deadline must be more than 72 hours away and within 180 days");
  });

  it("keeps the server's reason for codes the server raises for several reasons", () => {
    const cases: Array<[string, string]> = [
      ["ISSUE_NOT_OPEN", "This bounty no longer accepts applications"],
      ["APPLICATION_NOT_WITHDRAWABLE", "This application was just processed and cannot be withdrawn"],
      ["INVALID_ATTACHMENT", "This file was just attached elsewhere"],
      ["FORBIDDEN", "Only the assigned developer can create a draft"],
      ["NOT_FOUND", "Bounty not found"],
    ];
    for (const [code, message] of cases) expect(errorMessage(gql(code, message), "Could not save.")).toBe(message);
  });

  it("keeps a specific input error and the first field error behind a bare one", () => {
    expect(errorMessage(gql("BAD_USER_INPUT", "Provide a valid HTTPS evidence link"), "Could not save.")).toBe("Provide a valid HTTPS evidence link");
    const fieldError = new GraphQLRequestError({ message: "Invalid input", extensions: { code: "BAD_USER_INPUT", details: { formErrors: [], fieldErrors: { deliveryDeadline: ["The delivery deadline must be in the future and within 180 days"] } } } } as never);
    expect(errorMessage(fieldError, "Could not select developer.")).toBe("The delivery deadline must be in the future and within 180 days");
  });

  it("falls back to the general sentence for internal, generic or missing codes", () => {
    expect(errorMessage(gql("INTERNAL_SERVER_ERROR", "Unexpected error."), "Could not fund the escrow.")).toBe("Could not fund the escrow.");
    expect(errorMessage(gql("BAD_USER_INPUT", "Invalid input"), "Could not fund the escrow.")).toBe("Could not fund the escrow.");
    expect(errorMessage(new GraphQLRequestError({ message: "Unexpected error." } as never), "Could not fund the escrow.")).toBe("Could not fund the escrow.");
    expect(errorMessage(gql("SOMETHING_NEW", "execution reverted: 0x4e487b71"), "Could not fund the escrow.")).toBe("Could not fund the escrow.");
  });

  it("hides raw chain errors", () => {
    expect(errorMessage(new Error("execution reverted: 0x4e487b71"), "Could not release the escrow.")).toBe("Could not release the escrow.");
    expect(errorMessage(new Error("The contract function \"release\" reverted.\n\nContract Call:\n  address: 0x5FbDB2315678afecb367f032d93F642f64180aa3\n\nVersion: viem@2"), "Could not release the escrow.")).toBe("Could not release the escrow.");
    expect(errorMessage("boom", "Could not release the escrow.")).toBe("Could not release the escrow.");
  });

  it("keeps the app's own wallet guidance", () => {
    const message = "Your wallet has 0x1234…abcd selected, not the signed-in account 0x9876…dcba. Switch accounts in the wallet and try again.";
    expect(errorMessage(new Error(message), "Could not fund the escrow.")).toBe(message);
  });

  it("explains a request the user cancelled in the wallet", () => {
    expect(errorMessage(new Error("User rejected the request."), "Could not fund the escrow.")).toBe("You cancelled the request in your wallet.");
  });
});
