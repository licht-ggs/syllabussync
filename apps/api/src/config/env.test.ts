import { describe, expect, it } from "vitest";
import { envSchema } from "./env.js";

describe("envSchema", () => {
  it("allows local API operation without Supabase configured", () => {
    expect(envSchema.safeParse({}).success).toBe(true);
    expect(
      envSchema.safeParse({
        SUPABASE_URL: "",
        SUPABASE_PUBLISHABLE_KEY: "",
      }).success,
    ).toBe(true);
  });

  it("requires Supabase URL and publishable key as a pair", () => {
    expect(
      envSchema.safeParse({ SUPABASE_URL: "https://example.supabase.co" })
        .success,
    ).toBe(false);
  });

  it("keeps AI extraction disabled by default", () => {
    const parsed = envSchema.parse({});
    expect(parsed.AI_EXTRACTION_ENABLED).toBe("false");
  });

  it("keeps the workspace assistant disabled by default", () => {
    const parsed = envSchema.parse({});
    expect(parsed.AI_ASSISTANT_ENABLED).toBe("false");
    expect(parsed.AI_ASSISTANT_DISCLOSURE_VERSION).toBe(
      "syllabussync-assistant-v2",
    );
  });

  it("requires a credential-free HTTPS OpenAI base URL", () => {
    expect(
      envSchema.safeParse({
        OPENAI_BASE_URL: "http://provider.example/v1",
      }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({
        OPENAI_BASE_URL: "https://user:password@provider.example/v1",
      }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({
        OPENAI_BASE_URL: "https://api.openai.com/v1",
      }).success,
    ).toBe(true);
    expect(
      envSchema.safeParse({
        OPENAI_BASE_URL: "https://provider.example/v1",
      }).success,
    ).toBe(false);
  });

  it("requires both an OpenAI key and an approved retention mode when AI extraction is enabled", () => {
    expect(
      envSchema.safeParse({
        AI_EXTRACTION_ENABLED: "true",
        OPENAI_DATA_RETENTION_MODE: "zdr",
      }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({
        AI_EXTRACTION_ENABLED: "true",
        OPENAI_API_KEY: "test-key",
        OPENAI_DATA_RETENTION_MODE: "none",
      }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({
        AI_EXTRACTION_ENABLED: "true",
        OPENAI_API_KEY: "test-key",
        OPENAI_DATA_RETENTION_MODE: "zdr",
      }).success,
    ).toBe(true);
  });

  it("requires an OpenAI key and explicit retention mode when the assistant is enabled", () => {
    expect(
      envSchema.safeParse({
        AI_ASSISTANT_ENABLED: "true",
        OPENAI_API_KEY: "test-key",
        OPENAI_DATA_RETENTION_MODE: "none",
      }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({
        AI_ASSISTANT_ENABLED: "true",
        OPENAI_API_KEY: "test-key",
        OPENAI_DATA_RETENTION_MODE: "standard",
      }).success,
    ).toBe(true);
    expect(
      envSchema.safeParse({
        AI_ASSISTANT_ENABLED: "true",
        OPENAI_API_KEY: "test-key",
        OPENAI_DATA_RETENTION_MODE: "zdr",
      }).success,
    ).toBe(true);
  });

  it("does not allow standard OpenAI retention for requirement extraction", () => {
    expect(
      envSchema.safeParse({
        AI_EXTRACTION_ENABLED: "true",
        OPENAI_API_KEY: "test-key",
        OPENAI_DATA_RETENTION_MODE: "standard",
      }).success,
    ).toBe(false);
  });

  it("parses valid comma-separated CORS_ORIGIN values and rejects paths or queries", () => {
    const parsed = envSchema.safeParse({
      CORS_ORIGIN: "https://app.vercel.app/, http://localhost:5173",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.CORS_ORIGIN).toEqual([
        "https://app.vercel.app",
        "http://localhost:5173",
      ]);
    }
    expect(
      envSchema.safeParse({
        CORS_ORIGIN: "https://app.vercel.app/path",
      }).success,
    ).toBe(false);
  });
});
