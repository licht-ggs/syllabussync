import type { RequirementExtractionProvider } from "./requirement-extraction.js";

export type OpenAiProviderOptions = {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

const candidateJsonSchema = {
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: [
      "title",
      "description",
      "category",
      "source_page",
      "evidence_excerpt",
      "original_date_expression",
      "normalized_due_date",
      "normalized_due_time",
      "deadline_certainty",
      "confidence",
      "ambiguity_notes",
    ],
    properties: {
      title: { type: "string", minLength: 1, maxLength: 200 },
      description: { type: "string", maxLength: 2000 },
      category: {
        type: "string",
        enum: [
          "assignment",
          "examination",
          "quiz",
          "project",
          "presentation",
          "laboratory",
          "report",
          "activity",
          "other",
        ],
      },
      source_page: { type: "integer", minimum: 1, maximum: 200 },
      evidence_excerpt: { type: "string", minLength: 1, maxLength: 1200 },
      original_date_expression: { type: ["string", "null"], maxLength: 300 },
      normalized_due_date: {
        type: ["string", "null"],
        pattern: "^\\d{4}-\\d{2}-\\d{2}$",
      },
      normalized_due_time: {
        type: ["string", "null"],
        pattern: "^([01]\\d|2[0-3]):[0-5]\\d(:[0-5]\\d(\\.\\d{1,6})?)?$",
      },
      deadline_certainty: {
        type: "string",
        enum: ["exact", "ambiguous", "relative", "unspecified"],
      },
      confidence: { type: "number", minimum: 0, maximum: 1 },
      ambiguity_notes: {
        type: "array",
        maxItems: 10,
        items: { type: "string", minLength: 1, maxLength: 300 },
      },
    },
  },
  maxItems: 100,
};

export function createOpenAiRequirementProvider(
  options: OpenAiProviderOptions,
): RequirementExtractionProvider {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = (options.baseUrl ?? "https://api.openai.com/v1").replace(
    /\/$/,
    "",
  );

  return {
    providerId: "openai",
    modelId: options.model,
    async extract(pages) {
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        options.timeoutMs ?? 60_000,
      );
      try {
        const response = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: options.model,
            store: false,
            temperature: 0,
            response_format: {
              type: "json_schema",
              json_schema: {
                name: "syllabussync_requirement_candidates",
                strict: true,
                schema: candidateJsonSchema,
              },
            },
            messages: [
              {
                role: "system",
                content:
                  "Extract only task-like academic requirements that are supported by the supplied syllabus page text. Do not infer missing deadlines or times. Every title and deadline claim must use exact supporting text from one cited source page. Use exact for a fully determined date, ambiguous or relative for uncertain dates, and unspecified when no deadline is given. Return JSON only.",
              },
              {
                role: "user",
                content: JSON.stringify({ pages }),
              },
            ],
          }),
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`provider_http_${response.status}`);
        }
        const result = (await response.json()) as {
          choices?: Array<{ message?: { content?: string | null } }>;
        };
        const content = result.choices?.[0]?.message?.content;
        if (!content) throw new Error("provider_empty_output");
        return JSON.parse(content) as unknown;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
