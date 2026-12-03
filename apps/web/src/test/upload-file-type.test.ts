import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadFile } from "../lib/upload";

function stubFetch() {
  const announced: Array<{ fileType: string }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/uploads") {
      announced.push(JSON.parse(String(init?.body)));
      return Response.json({ attachmentId: "a1", uploadUrl: "/put", fileUrl: "/f" });
    }
    return Response.json({ sha256: "abc" });
  }));
  return announced;
}

describe("uploadFile content type", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["wrong.patch", "application/octet-stream", "text/x-diff"],
    ["fix.diff", "", "text/x-diff"],
    ["source.zip", "application/octet-stream", "application/zip"],
    ["source.zip", "application/x-zip-compressed", "application/zip"],
    ["note.txt", "text/plain", "text/plain"],
    ["photo.png", "image/png", "image/png"],
  ])("sends %s reported as %j as %s", async (name, type, expected) => {
    const announced = stubFetch();
    await uploadFile(new File(["x"], name, { type }), "DELIVERY", "issue1");
    expect(announced[0]?.fileType).toBe(expected);
    expect(vi.mocked(fetch).mock.calls[1]?.[1]?.headers).toEqual({ "content-type": expected });
  });
});
