import { describe, expect, it } from "vitest";
import { keyUrlMismatch } from "./provider";

// The mix-up that made "Test connection" answer 401: an OpenRouter key saved with OpenAI's URL.
describe("AI provider key and URL check", () => {
  it("an OpenRouter key needs the OpenRouter URL", () => {
    expect(keyUrlMismatch("https://api.openai.com/v1", "sk-or-v1-abc")).toMatch(
      /OpenRouter key.*https:\/\/openrouter\.ai\/api\/v1/,
    );
    expect(
      keyUrlMismatch("https://openrouter.ai/api/v1", "sk-or-v1-abc"),
    ).toBeNull();
  });

  it("the OpenRouter URL needs an OpenRouter key", () => {
    expect(
      keyUrlMismatch("https://openrouter.ai/api/v1", "sk-proj-abc"),
    ).toMatch(/isn't an OpenRouter key/);
  });

  it("keys without a known prefix, local servers and other providers pass", () => {
    expect(
      keyUrlMismatch("https://api.openai.com/v1", "sk-proj-abc"),
    ).toBeNull();
    expect(
      keyUrlMismatch("https://api.groq.com/openai/v1", "gsk_abc"),
    ).toBeNull();
    expect(keyUrlMismatch("http://localhost:11434/v1", "")).toBeNull();
  });
});
