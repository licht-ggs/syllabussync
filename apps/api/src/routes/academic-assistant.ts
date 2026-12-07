import {
  academicAssistantAnswerSchema,
  academicAssistantConsentRecordSchema,
  academicAssistantConsentRequestSchema,
  academicAssistantQuestionSchema,
  academicAssistantStatusSchema,
} from "@syllabussync/shared";
import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import {
  createOpenAiAcademicAnswerProvider,
  type AcademicAnswerProvider,
} from "../assistant/academic-answer-provider.js";
import { requireAuth } from "../middleware/auth.js";
import { createSupabaseClient } from "../services/supabase.js";

type ClientFactory = typeof createSupabaseClient;

const searchResultSchema = z.object({
  id: z.string().uuid(),
  document_id: z.string().uuid(),
  filename: z.string().min(1).max(255),
  content_type: z.enum([
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ]),
  unit_type: z.enum(["page", "slide"]),
  unit_count: z.number().int().positive().max(200),
  locator_type: z.enum(["page", "slide", "section"]),
  locator_value: z.string().min(1).max(200),
  extracted_text: z.string().min(1).max(5000),
});

const searchResultsSchema = z.array(searchResultSchema).max(12);

const requestLimitResultSchema = z
  .array(
    z
      .object({
        allowed: z.boolean(),
        retry_after_seconds: z.number().int().min(0).max(86_400),
      })
      .strict(),
  )
  .length(1);

const providerAnswerSchema = z
  .object({
    status: z.enum([
      "answered",
      "insufficient_evidence",
      "conflicting_evidence",
    ]),
    answer: z.string().trim().min(1).max(4000),
    evidence_ids: z.array(z.string().min(1).max(80)).max(8),
  })
  .strict();

function sendError(response: Response, status: number, error: string) {
  response.status(status).json({ error });
}

function getClient(
  request: Request,
  response: Response,
  factory: ClientFactory,
) {
  if (!request.authUser || !request.supabaseAccessToken) {
    sendError(response, 401, "Authentication required");
    return null;
  }
  return factory(request.supabaseAccessToken);
}

function isAssistantEnabled() {
  return (
    env.AI_ASSISTANT_ENABLED === "true" &&
    Boolean(env.OPENAI_API_KEY) &&
    env.OPENAI_DATA_RETENTION_MODE !== "none"
  );
}

function createDefaultProvider(): AcademicAnswerProvider | null {
  if (!isAssistantEnabled() || !env.OPENAI_API_KEY) return null;
  return createOpenAiAcademicAnswerProvider({
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL,
    baseUrl: env.OPENAI_BASE_URL,
  });
}

async function loadLatestConsent(
  client: ReturnType<ClientFactory>,
  ownerId: string,
) {
  const { data, error } = await client
    .from("academic_ai_processing_consents")
    .select(
      "id, owner_id, purpose, provider_category, disclosure_version, consent_status, created_at, revoked_at",
    )
    .eq("owner_id", ownerId)
    .eq("purpose", "workspace_academic_question_answering")
    .eq("provider_category", "openai")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return { error: true as const, consent: null };
  if (!data) return { error: false as const, consent: null };
  const consent = academicAssistantConsentRecordSchema.safeParse(data);
  if (!consent.success) return { error: true as const, consent: null };
  return { error: false as const, consent: consent.data };
}

export function createAcademicAssistantRouter(
  options: {
    authMiddleware?: RequestHandler;
    clientFactory?: ClientFactory;
    providerFactory?: () => AcademicAnswerProvider | null;
    isEnabled?: () => boolean;
    disclosureVersion?: string;
    model?: string;
    dataRetentionMode?: typeof env.OPENAI_DATA_RETENTION_MODE;
  } = {},
) {
  const router = Router();
  const authMiddleware = options.authMiddleware ?? requireAuth;
  const clientFactory = options.clientFactory ?? createSupabaseClient;
  const providerFactory = options.providerFactory ?? createDefaultProvider;
  const isEnabled = options.isEnabled ?? isAssistantEnabled;
  const disclosureVersion =
    options.disclosureVersion ?? env.AI_ASSISTANT_DISCLOSURE_VERSION;
  const model = options.model ?? env.OPENAI_MODEL;
  const dataRetentionMode =
    options.dataRetentionMode ?? env.OPENAI_DATA_RETENTION_MODE;
  router.use(authMiddleware);

  router.get("/status", async (request, response) => {
    const client = getClient(request, response, clientFactory);
    if (!client || !request.authUser) return;
    const latest = await loadLatestConsent(client, request.authUser.id);
    if (latest.error)
      return sendError(
        response,
        500,
        "Academic assistant consent could not be loaded.",
      );

    const activeConsent =
      latest.consent?.consent_status === "granted" &&
      latest.consent.disclosure_version === disclosureVersion
        ? latest.consent
        : null;
    const status = academicAssistantStatusSchema.safeParse({
      enabled: isEnabled(),
      provider_category: "openai",
      model,
      data_retention_mode:
        dataRetentionMode === "none" ? null : dataRetentionMode,
      disclosure_version: disclosureVersion,
      consent_status: activeConsent?.consent_status ?? null,
      consented_at: activeConsent?.created_at ?? null,
    });
    if (!status.success)
      return sendError(
        response,
        500,
        "Academic assistant status could not be loaded.",
      );
    response.json(status.data);
  });

  router.post("/consent", async (request, response) => {
    const client = getClient(request, response, clientFactory);
    if (!client) return;
    const input = academicAssistantConsentRequestSchema.safeParse(request.body);
    if (!input.success)
      return sendError(response, 400, "Invalid academic assistant consent.");
    if (input.data.consent_status === "granted" && !isEnabled())
      return sendError(
        response,
        409,
        "Academic assistant processing is not enabled until provider safeguards are configured.",
      );

    const { data, error } = await client.rpc(
      "record_academic_workspace_assistant_consent",
      {
        p_disclosure_version: disclosureVersion,
        p_provider_category: "openai",
        p_consent_status: input.data.consent_status,
      },
    );
    if (error)
      return sendError(
        response,
        500,
        "Academic assistant consent could not be saved.",
      );
    const consent = academicAssistantConsentRecordSchema.safeParse(data);
    if (!consent.success)
      return sendError(
        response,
        500,
        "Academic assistant consent could not be confirmed.",
      );
    response.json(consent.data);
  });

  router.post("/query", async (request, response) => {
    const client = getClient(request, response, clientFactory);
    if (!client || !request.authUser) return;
    const input = academicAssistantQuestionSchema.safeParse(request.body);
    if (!input.success)
      return sendError(response, 400, "Enter a valid academic question.");
    if (!isEnabled())
      return sendError(response, 503, "The academic assistant is disabled.");

    const latest = await loadLatestConsent(client, request.authUser.id);
    if (latest.error)
      return sendError(
        response,
        500,
        "Academic assistant consent could not be verified.",
      );
    if (
      latest.consent?.consent_status !== "granted" ||
      latest.consent.disclosure_version !== disclosureVersion
    )
      return sendError(
        response,
        409,
        "Review and grant the current academic assistant consent before asking questions.",
      );

    const { data: requestLimitData, error: requestLimitError } =
      await client.rpc("consume_academic_assistant_request_limit");
    const requestLimit = requestLimitResultSchema.safeParse(requestLimitData);
    if (requestLimitError || !requestLimit.success || !requestLimit.data[0])
      return sendError(
        response,
        503,
        "The academic assistant request limit could not be verified.",
      );
    const requestLimitValue = requestLimit.data[0];
    if (!requestLimitValue.allowed) {
      response.setHeader(
        "Retry-After",
        String(Math.max(1, requestLimitValue.retry_after_seconds)),
      );
      return sendError(
        response,
        429,
        "You have reached the academic assistant request limit. Please wait before trying again.",
      );
    }

    const { data, error } = await client.rpc(
      "search_academic_document_segments",
      { p_query: input.data.question, p_limit: 8 },
    );
    const results = searchResultsSchema.safeParse(data);
    if (error || !results.success)
      return sendError(
        response,
        500,
        "Your academic materials could not be searched.",
      );
    if (!results.data.length) {
      const noEvidence = academicAssistantAnswerSchema.safeParse({
        status: "insufficient_evidence",
        answer:
          "I could not find enough supporting information in the materials you uploaded to answer this reliably.",
        citations: [],
      });
      if (!noEvidence.success)
        return sendError(response, 500, "The assistant response was invalid.");
      return response.json(noEvidence.data);
    }

    const currentConsent = await loadLatestConsent(client, request.authUser.id);
    if (currentConsent.error)
      return sendError(
        response,
        500,
        "Academic assistant consent could not be verified.",
      );
    if (
      currentConsent.consent?.consent_status !== "granted" ||
      currentConsent.consent.disclosure_version !== disclosureVersion
    )
      return sendError(
        response,
        409,
        "Academic assistant consent is no longer active.",
      );

    const provider = providerFactory();
    if (!provider)
      return sendError(response, 503, "The academic assistant is unavailable.");

    const providerEvidence = results.data.slice(0, 8).map((result) => ({
      id: result.id,
      filename: result.filename,
      locator_type: result.locator_type,
      locator_value: result.locator_value,
      extracted_text: Array.from(result.extracted_text)
        .slice(0, 1_200)
        .join(""),
    }));

    let rawAnswer: unknown;
    try {
      rawAnswer = await provider.answer(input.data.question, providerEvidence);
    } catch {
      return sendError(
        response,
        502,
        "The assistant could not produce a verified response. Please try again.",
      );
    }

    const answer = providerAnswerSchema.safeParse(rawAnswer);
    if (!answer.success)
      return sendError(
        response,
        502,
        "The assistant returned an invalid response. Please try again.",
      );
    if (answer.data.status === "insufficient_evidence") {
      const abstention = academicAssistantAnswerSchema.safeParse({
        status: "insufficient_evidence",
        answer:
          "I could not find enough supporting information in the materials you uploaded to answer this reliably.",
        citations: [],
      });
      if (!abstention.success)
        return sendError(response, 500, "The assistant response was invalid.");
      return response.json(abstention.data);
    }

    const retrievedById = new Map(
      results.data.map((result) => [result.id, result]),
    );
    const providerEvidenceById = new Map(
      providerEvidence.map((evidence) => [evidence.id, evidence]),
    );
    const citedIds = answer.data.evidence_ids;
    const citedResults = citedIds.map((id) => {
      const result = retrievedById.get(id);
      const evidence = providerEvidenceById.get(id);
      return result && evidence ? { result, evidence } : undefined;
    });
    const verifiedCitedResults = citedResults.filter(
      (item): item is NonNullable<typeof item> => item !== undefined,
    );
    if (
      !citedIds.length ||
      citedIds.length !== new Set(citedIds).size ||
      verifiedCitedResults.length !== citedIds.length ||
      (answer.data.status === "conflicting_evidence" &&
        new Set(verifiedCitedResults.map((result) => result.result.document_id))
          .size < 2)
    )
      return sendError(
        response,
        502,
        "The assistant response did not contain verifiable source citations.",
      );

    const groundedAnswer = academicAssistantAnswerSchema.safeParse({
      status: answer.data.status,
      answer: answer.data.answer,
      citations: verifiedCitedResults.map(({ result, evidence }) => ({
        document_id: result.document_id,
        filename: result.filename,
        content_type: result.content_type,
        locator_type: result.locator_type,
        locator_value: result.locator_value,
        excerpt: evidence.extracted_text,
      })),
    });
    if (!groundedAnswer.success)
      return sendError(response, 502, "The assistant response was invalid.");
    response.json(groundedAnswer.data);
  });

  return router;
}

export const academicAssistantRouter = createAcademicAssistantRouter();
