import { it, expect, vi, afterEach } from "vitest";
import { callGemini } from "./gemini";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("keeps credentials out of URLs and never falls back on quota exhaustion", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-secret");
  vi.stubEnv("AI_PROVIDER", "openai");
  vi.stubEnv("GEMINI_MODEL", "paid");
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", fetch);
  await expect(callGemini("test", {})).rejects.toThrow("quota");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toMatch(/gemini-4-hydrogen:generateContent$/);
  expect(fetch.mock.calls[0][1].headers["x-goog-api-key"]).toBe("test-secret");
});
it("uses a reviewed fallback for retired models and parses multipart output", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test");
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(
      Response.json({
        candidates: [
          { content: { parts: [{ thought: true, text: "skip" }, { text: "{" }, { text: "}" }] } },
        ],
      }),
    );
  vi.stubGlobal("fetch", fetch);
  expect(await callGemini("test", {})).toEqual({});
  expect(fetch.mock.calls[1][0]).toContain("gemini-3.5-flash-lite");
});
