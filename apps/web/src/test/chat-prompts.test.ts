import { describe, expect, it } from "vitest";
import { chatPrompts } from "@bloody-roar/shared/chat-prompts";

describe("chat prompts by room kind and bounty status (US-172)", () => {
  it("asks an applicant about experience, reproduction and time while the bounty is open", () => {
    expect(chatPrompts({ kind: "APPLICATION", status: "OPEN", asClient: true, criteria: ["ignored"] })).toEqual([
      "Have you fixed a similar issue before?",
      "What do you need to reproduce the bug?",
      "How long do you expect this to take?",
    ]);
  });

  it("asks the client for reproduction details when the applicant writes", () => {
    expect(chatPrompts({ kind: "APPLICATION", status: "OPEN", asClient: false, criteria: [] })).toEqual([
      "Can you share the steps to reproduce the bug?",
      "Which version or environment is affected?",
      "Is there a log or failing test I can look at?",
    ]);
  });

  it("stops application openers once a developer has been selected", () => {
    for (const status of ["AWAITING_FUNDING", "IN_PROGRESS", "COMPLETED"]) {
      expect(chatPrompts({ kind: "APPLICATION", status, asClient: true, criteria: [] })).toEqual([]);
    }
  });

  it("talks about funding and scope while the work room awaits funding", () => {
    expect(chatPrompts({ kind: "ISSUE_WORK", status: "AWAITING_FUNDING", asClient: true, criteria: ["A"] })).toEqual([
      "Is the delivery deadline still realistic for you?",
      "Anything you need from me before you start?",
    ]);
    expect(chatPrompts({ kind: "ISSUE_WORK", status: "AWAITING_FUNDING", asClient: false, criteria: ["A"] })).toEqual([
      "When do you plan to fund the escrow?",
      'Can you confirm what "A" should cover?',
    ]);
  });

  it("adds one question per approved criterion while work is in progress, at most three", () => {
    expect(chatPrompts({ kind: "ISSUE_WORK", status: "IN_PROGRESS", asClient: true, criteria: ["A", "B", "C", "D"] })).toEqual([
      "Were you able to reproduce the bug?",
      "Is anything blocking you?",
      'Does the fix meet "A"?',
      'Does the fix meet "B"?',
      'Does the fix meet "C"?',
    ]);
    expect(chatPrompts({ kind: "ISSUE_WORK", status: "IN_PROGRESS", asClient: false, criteria: ["A"] })).toEqual([
      "I reproduced the bug. What I found:",
      "I am blocked on:",
      'Can you confirm what "A" should cover?',
    ]);
  });

  it("switches to review questions once a delivery is waiting for the client", () => {
    expect(chatPrompts({ kind: "ISSUE_WORK", status: "IN_PROGRESS", delivered: true, asClient: true, criteria: ["A"] })).toEqual([
      "I am reviewing your delivery. A question about:",
      "How did you test the fix?",
      'Does the fix meet "A"?',
    ]);
    expect(chatPrompts({ kind: "ISSUE_WORK", status: "IN_PROGRESS", delivered: true, asClient: false, criteria: ["A"] })).toEqual([
      "Is anything in my delivery unclear?",
      "Do you need anything else to review it?",
    ]);
  });

  it("keeps only the base prompts when no criterion is approved", () => {
    expect(chatPrompts({ kind: "ISSUE_WORK", status: "IN_PROGRESS", asClient: true, criteria: [] })).toHaveLength(2);
  });

  it("offers nothing in a dispute or after the bounty ends", () => {
    for (const status of ["DISPUTED", "COMPLETED", "CANCELLED"]) {
      expect(chatPrompts({ kind: "ISSUE_WORK", status, asClient: true, criteria: ["A"] })).toEqual([]);
      expect(chatPrompts({ kind: "ISSUE_WORK", status, asClient: false, criteria: ["A"] })).toEqual([]);
    }
  });
});
