import { describe, expect, it } from "vitest";
import { isEmailConflict, normalizeProfileInput } from "../graphql/modules/user/profile-input";

describe("normalizeProfileInput", () => {
  it("normalizes an email before persistence", () => {
    expect(normalizeProfileInput({ email: "  Hieu@Example.COM  " }).email).toBe("hieu@example.com");
  });

  it("trims the bio", () => {
    expect(normalizeProfileInput({ bio: "  spaced bio  " }).bio).toBe("spaced bio");
  });

  it("turns an empty email into null", () => {
    expect(normalizeProfileInput({ email: "   " }).email).toBeNull();
  });

  it("keeps http(s) profile links, clears empty ones and rejects other schemes", () => {
    expect(normalizeProfileInput({ linkedinUrl: " https://linkedin.com/in/me " }).linkedinUrl).toBe("https://linkedin.com/in/me");
    expect(normalizeProfileInput({ portfolioUrl: "" }).portfolioUrl).toBeNull();
    expect(() => normalizeProfileInput({ githubUrl: "javascript:alert(1)" })).toThrow();
  });

  it("rejects an invalid email", () => {
    expect(() => normalizeProfileInput({ email: "not-an-email" })).toThrow();
  });

  it("recognizes only Prisma email uniqueness conflicts", () => {
    expect(isEmailConflict({ code: "P2002", meta: { target: ["email"] } })).toBe(true);
    expect(isEmailConflict({ code: "P2002", meta: { target: ["walletAddress"] } })).toBe(false);
    expect(isEmailConflict(new Error("database unavailable"))).toBe(false);
  });

  it("accepts a complete valid profile and trims text fields", () => {
    expect(normalizeProfileInput({
      name: "  Tram  ",
      bio: "Frontend and testing",
      avatar: "https://cdn.example.com/a.png",
      skills: [" react ", "vitest"],
      location: " Da Nang ",
      role: "DEVELOPER",
    })).toEqual({
      name: "Tram",
      bio: "Frontend and testing",
      avatar: "https://cdn.example.com/a.png",
      skills: ["react", "vitest"],
      location: "Da Nang",
      role: "DEVELOPER",
    });
  });

  it("rejects a blank name and names over 50 characters", () => {
    expect(() => normalizeProfileInput({ name: "   " })).toThrow();
    expect(() => normalizeProfileInput({ name: "a".repeat(51) })).toThrow();
    expect(normalizeProfileInput({ name: "a".repeat(50) }).name).toHaveLength(50);
  });

  it("limits the bio to 200 characters", () => {
    expect(normalizeProfileInput({ bio: "b".repeat(200) }).bio).toHaveLength(200);
    expect(() => normalizeProfileInput({ bio: "b".repeat(201) })).toThrow();
  });

  it("only allows http and https avatar URLs", () => {
    expect(() => normalizeProfileInput({ avatar: "javascript:alert(1)" })).toThrow();
    expect(() => normalizeProfileInput({ avatar: "ftp://example.com/a.png" })).toThrow();
    expect(() => normalizeProfileInput({ avatar: "not a url" })).toThrow();
    expect(normalizeProfileInput({ avatar: "http://example.com/a.png" }).avatar).toBe("http://example.com/a.png");
  });

  it("limits skills to 30 non-empty entries of at most 40 characters", () => {
    expect(() => normalizeProfileInput({ skills: [" "] })).toThrow();
    expect(() => normalizeProfileInput({ skills: ["s".repeat(41)] })).toThrow();
    expect(() => normalizeProfileInput({ skills: Array.from({ length: 31 }, (_, i) => `skill-${i}`) })).toThrow();
    expect(normalizeProfileInput({ skills: Array.from({ length: 30 }, (_, i) => `skill-${i}`) }).skills).toHaveLength(30);
  });

  it("rejects an unknown role", () => {
    expect(() => normalizeProfileInput({ role: "ADMIN" as "CLIENT" })).toThrow();
  });

  it("keeps explicit nulls so fields can be cleared", () => {
    expect(normalizeProfileInput({ name: null, bio: null, avatar: null, location: null })).toEqual({
      name: null,
      bio: null,
      avatar: null,
      location: null,
    });
  });
});
