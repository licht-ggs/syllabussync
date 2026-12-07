import { describe, expect, it, vi } from "vitest";
import { createOpenAiRequirementProvider } from "./openai-requirement-provider.js";

describe("OpenAI requirement provider", () => {
  it("uses a non-stored structured chat request and provider metadata", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "[]",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const provider = createOpenAiRequirementProvider({
      apiKey: "test-api-key",
      model: "test-model",
      baseUrl: "https://provider.example/v1",
      fetchImpl,
    });

    await expect(
      provider.extract([
        {
          page_number: 1,
          extracted_text: "Assignment due June 3.",
        },
      ]),
    ).resolves.toEqual([]);
    expect(provider.providerId).toBe("openai");
    expect(provider.modelId).toBe("test-model");
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://provider.example/v1/chat/completions");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer test-api-key",
      "Content-Type": "application/json",
    });
    const body = JSON.parse(String(init?.body));
    expect(body.store).toBe(false);
    expect(body.response_format.type).toBe("json_schema");
  });

  it("rejects provider responses without JSON output", async () => {
    const provider = createOpenAiRequirementProvider({
      apiKey: "test-api-key",
      model: "test-model",
      fetchImpl: vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ choices: [{ message: { content: null } }] }),
            { status: 200 },
          ),
        ),
    });

    await expect(
      provider.extract([
        { page_number: 1, extracted_text: "Assignment due June 3." },
      ]),
    ).rejects.toThrow("provider_empty_output");
  });
});
