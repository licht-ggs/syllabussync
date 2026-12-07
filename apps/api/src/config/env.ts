import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv({ path: "../../.env" });

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    SUPABASE_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().url().optional(),
    ),
    SUPABASE_PUBLISHABLE_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(1).optional(),
    ),
    SUPABASE_SERVICE_ROLE_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(1).optional(),
    ),
    AI_EXTRACTION_ENABLED: z
      .enum(["true", "false"])
      .optional()
      .default("false"),
    AI_DISCLOSURE_VERSION: z
      .string()
      .min(1)
      .max(120)
      .optional()
      .default("syllabussync-ai-v1"),
    AI_ASSISTANT_ENABLED: z.enum(["true", "false"]).optional().default("false"),
    AI_ASSISTANT_DISCLOSURE_VERSION: z
      .string()
      .min(1)
      .max(120)
      .optional()
      .default("syllabussync-assistant-v2"),
    OPENAI_API_KEY: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().trim().min(1).optional(),
    ),
    OPENAI_MODEL: z.string().min(1).max(120).optional().default("gpt-4.1-mini"),
    OPENAI_BASE_URL: z
      .string()
      .url()
      .optional()
      .default("https://api.openai.com/v1")
      .superRefine((value, context) => {
        const url = new URL(value);
        if (
          url.protocol !== "https:" ||
          url.origin !== "https://api.openai.com" ||
          !["/v1", "/v1/"].includes(url.pathname) ||
          url.username ||
          url.password ||
          url.search ||
          url.hash
        ) {
          context.addIssue({
            code: "custom",
            message:
              "OPENAI_BASE_URL must be https://api.openai.com/v1 without credentials, a query, or a fragment",
          });
        }
      }),
    OPENAI_DATA_RETENTION_MODE: z
      .enum(["none", "standard", "zdr", "modified_abuse_monitoring"])
      .optional()
      .default("none"),
    CORS_ORIGIN: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .optional()
        .transform((value) =>
          value
            ? value
                .split(",")
                .map((origin) => origin.trim())
                .filter(Boolean)
            : [],
        )
        .superRefine((origins, context) => {
          for (const origin of origins) {
            try {
              const url = new URL(origin);
              if (
                !["http:", "https:"].includes(url.protocol) ||
                url.pathname !== "/" ||
                url.search ||
                url.hash
              ) {
                context.addIssue({
                  code: "custom",
                  message: `Invalid CORS_ORIGIN entry: ${origin}`,
                });
              }
            } catch {
              context.addIssue({
                code: "custom",
                message: `Invalid CORS_ORIGIN URL: ${origin}`,
              });
            }
          }
        })
        .transform((origins) =>
          origins.map((origin) => new URL(origin).origin),
        ),
    ),
  })
  .superRefine((env, context) => {
    if (Boolean(env.SUPABASE_URL) !== Boolean(env.SUPABASE_PUBLISHABLE_KEY)) {
      context.addIssue({
        code: "custom",
        message:
          "SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be configured together",
      });
    }
    if (env.AI_EXTRACTION_ENABLED === "true") {
      if (!env.OPENAI_API_KEY) {
        context.addIssue({
          code: "custom",
          path: ["OPENAI_API_KEY"],
          message: "AI extraction requires OPENAI_API_KEY",
        });
      }
      if (
        env.OPENAI_DATA_RETENTION_MODE !== "zdr" &&
        env.OPENAI_DATA_RETENTION_MODE !== "modified_abuse_monitoring"
      ) {
        context.addIssue({
          code: "custom",
          path: ["OPENAI_DATA_RETENTION_MODE"],
          message:
            "AI extraction requires an approved ZDR or modified-abuse-monitoring mode",
        });
      }
    }
    if (env.AI_ASSISTANT_ENABLED === "true") {
      if (!env.OPENAI_API_KEY) {
        context.addIssue({
          code: "custom",
          path: ["OPENAI_API_KEY"],
          message: "The academic assistant requires OPENAI_API_KEY",
        });
      }
      if (env.OPENAI_DATA_RETENTION_MODE === "none") {
        context.addIssue({
          code: "custom",
          path: ["OPENAI_DATA_RETENTION_MODE"],
          message:
            "The academic assistant requires an explicitly configured OpenAI data-retention mode",
        });
      }
    }
  });

const result = envSchema.safeParse(process.env);

if (!result.success) {
  throw new Error(`Invalid environment configuration: ${result.error.message}`);
}

export const env = result.data;
