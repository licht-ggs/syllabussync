import { z } from "zod";

const uuidSchema = z.string().uuid();

export const academicAssistantConsentStatusSchema = z.enum([
  "granted",
  "revoked",
]);

export const academicAssistantRetentionModeSchema = z.enum([
  "standard",
  "zdr",
  "modified_abuse_monitoring",
]);

export const academicAssistantConsentRequestSchema = z
  .object({
    consent_status: academicAssistantConsentStatusSchema,
  })
  .strict();

export const academicAssistantConsentRecordSchema = z.object({
  id: uuidSchema,
  owner_id: uuidSchema,
  purpose: z.literal("workspace_academic_question_answering"),
  provider_category: z.literal("openai"),
  disclosure_version: z.string().min(1).max(120),
  consent_status: academicAssistantConsentStatusSchema,
  created_at: z.string().datetime({ offset: true }),
  revoked_at: z.string().datetime({ offset: true }).nullable(),
});

export const academicAssistantStatusSchema = z.object({
  enabled: z.boolean(),
  provider_category: z.literal("openai"),
  model: z.string().min(1).max(120),
  data_retention_mode: academicAssistantRetentionModeSchema.nullable(),
  disclosure_version: z.string().min(1).max(120),
  consent_status: academicAssistantConsentStatusSchema.nullable(),
  consented_at: z.string().datetime({ offset: true }).nullable(),
});

export const academicAssistantQuestionSchema = z
  .object({
    question: z.string().trim().min(1).max(1000),
  })
  .strict();

export const academicAssistantCitationSchema = z.object({
  document_id: uuidSchema,
  filename: z.string().min(1).max(255),
  content_type: z.enum([
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ]),
  locator_type: z.enum(["page", "slide", "section"]),
  locator_value: z.string().min(1).max(200),
  excerpt: z.string().min(1).max(5000),
});

export const academicAssistantAnswerSchema = z.object({
  status: z.enum(["answered", "insufficient_evidence", "conflicting_evidence"]),
  answer: z.string().trim().min(1).max(4000),
  citations: z.array(academicAssistantCitationSchema).max(8),
});

export type AcademicAssistantAnswer = z.infer<
  typeof academicAssistantAnswerSchema
>;
export type AcademicAssistantCitation = z.infer<
  typeof academicAssistantCitationSchema
>;
export type AcademicAssistantStatus = z.infer<
  typeof academicAssistantStatusSchema
>;
