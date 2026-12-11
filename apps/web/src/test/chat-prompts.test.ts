import { describe, expect, it } from "vitest";
import { chatPrompts } from "../lib/chat-prompts";

describe("chat prompts (US-172)", () => {
  it("asks an applicant about experience, reproduction and time when the client writes", () => {
    expect(chatPrompts({ kind: "APPLICATION", asClient: true, criteria: ["ignored"] })).toEqual([
      "Have you fixed a similar issue before?",
      "What do you need to reproduce the bug?",
      "How long do you expect this to take?",
    ]);
  });

  it("asks the client for reproduction details when the applicant writes", () => {
    expect(chatPrompts({ kind: "APPLICATION", asClient: false, criteria: [] })).toEqual([
      "Can you share the steps to reproduce the bug?",
      "Which version or environment is affected?",
      "Is there a log or failing test I can look at?",
    ]);
  });

  it("adds one question per approved criterion in the work room, at most three", () => {
    expect(chatPrompts({ kind: "ISSUE_WORK", asClient: true, criteria: ["A", "B", "C", "D"] })).toEqual([
      "Were you able to reproduce the bug?",
      "Is anything blocking you?",
      'Does the fix meet "A"?',
      'Does the fix meet "B"?',
      'Does the fix meet "C"?',
    ]);
  });

  it("gives the developer progress openers and criterion questions in the work room", () => {
    expect(chatPrompts({ kind: "ISSUE_WORK", asClient: false, criteria: ["A"] })).toEqual([
      "I reproduced the bug. What I found:",
      "I am blocked on:",
      'Can you confirm what "A" should cover?',
    ]);
  });

  it("keeps only the base prompts when no criterion is approved", () => {
    expect(chatPrompts({ kind: "ISSUE_WORK", asClient: true, criteria: [] })).toHaveLength(2);
  });
});
