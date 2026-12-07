import express, { type RequestHandler } from "express";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AcademicAnswerProvider } from "../assistant/academic-answer-provider.js";
import { createAcademicAssistantRouter } from "./academic-assistant.js";

const ownerId = "11111111-1111-4111-8111-111111111111";
const documentId = "22222222-2222-4222-8222-222222222222";
const segmentId = "33333333-3333-4333-8333-333333333333";
const accessToken = "test-access-token";
const disclosureVersion = "assistant-test-v1";

const grantedConsent = {
  id: "44444444-4444-4444-8444-444444444444",
  owner_id: ownerId,
  purpose: "workspace_academic_question_answering",
  provider_category: "openai",
  disclosure_version: disclosureVersion,
  consent_status: "granted",
  created_at: "2026-12-01T00:00:00.000Z",
  revoked_at: null,
};

const searchResult = {
  id: segmentId,
  document_id: documentId,
  filename: "Biology.pptx",
  content_type:
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  unit_type: "slide",
  unit_count: 12,
  locator_type: "slide",
  locator_value: "4",
  extracted_text: "Midterm examination: Units 1–3.",
};

function createConsentQuery(
  consent: unknown,
  error: unknown = null,
  consentReads: unknown[] = [],
) {
  const filters: Array<[string, string]> = [];
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn((column: string, value: string) => {
      filters.push([column, value]);
      return query;
    }),
    order: vi.fn(() => query),
    limit: vi.fn(() => query),
    maybeSingle: vi.fn().mockImplementation(() => {
      const currentConsent =
        consentReads.length > 0 ? consentReads.shift() : consent;
      return Promise.resolve({ data: currentConsent, error });
    }),
  };
  return { query, filters };
}

function createTestApp(
  options: {
    consent?: unknown;
    consentReads?: unknown[];
    consentError?: unknown;
    searchResults?: unknown;
    searchError?: unknown;
    requestLimitResult?: unknown;
    requestLimitError?: unknown;
    consentWriteResult?: unknown;
    provider?: AcademicAnswerProvider | null;
    unauthenticated?: boolean;
    assistantEnabled?: boolean;
    dataRetentionMode?:
      | "none"
      | "standard"
      | "zdr"
      | "modified_abuse_monitoring";
  } = {},
) {
  const consentReads = [...(options.consentReads ?? [])];
  const consentQuery = createConsentQuery(
    options.consent === undefined ? grantedConsent : options.consent,
    options.consentError,
    consentReads,
  );
  const rpc = vi.fn().mockImplementation((name: string) => {
    if (name === "consume_academic_assistant_request_limit") {
      return Promise.resolve({
        data:
          options.requestLimitResult === undefined
            ? [{ allowed: true, retry_after_seconds: 0 }]
            : options.requestLimitResult,
        error: options.requestLimitError ?? null,
      });
    }
    if (name === "record_academic_workspace_assistant_consent") {
      return Promise.resolve({
        data: options.consentWriteResult ?? grantedConsent,
        error: null,
      });
    }
    return Promise.resolve({
      data:
        options.searchResults === undefined
          ? [searchResult]
          : options.searchResults,
      error: options.searchError ?? null,
    });
  });
  const client = {
    from: vi.fn(() => consentQuery.query),
    rpc,
  } as unknown as SupabaseClient;
  const clientFactory = vi.fn(() => client);
  const authMiddleware: RequestHandler = (req, _res, next) => {
    if (!options.unauthenticated) {
      req.authUser = { id: ownerId } as User;
      req.supabaseAccessToken = accessToken;
    }
    next();
  };
  const providerFactory = vi.fn(() => options.provider ?? null);
  const app = express();
  app.use(express.json());
  app.use(
    "/api/academic-assistant",
    createAcademicAssistantRouter({
      authMiddleware,
      clientFactory,
      providerFactory,
      isEnabled: () => options.assistantEnabled ?? true,
      disclosureVersion,
      model: "test-model",
      dataRetentionMode: options.dataRetentionMode ?? "zdr",
    }),
  );
  return {
    app,
    clientFactory,
    consentFilters: consentQuery.filters,
    providerFactory,
    rpc,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("academic assistant API", () => {
  it("rejects unauthenticated requests before accessing the database", async () => {
    const { app, clientFactory, rpc } = createTestApp({
      unauthenticated: true,
    });
    const response = await request(app).get("/api/academic-assistant/status");

    expect(response.status).toBe(401);
    expect(clientFactory).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reports owner-scoped consent without returning provider credentials", async () => {
    const { app, clientFactory, consentFilters } = createTestApp({
      dataRetentionMode: "standard",
    });
    const response = await request(app).get("/api/academic-assistant/status");

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      enabled: true,
      model: "test-model",
      data_retention_mode: "standard",
      consent_status: "granted",
    });
    expect(response.body).not.toHaveProperty("api_key");
    expect(clientFactory).toHaveBeenCalledWith(accessToken);
    expect(consentFilters).toContainEqual(["owner_id", ownerId]);
    expect(consentFilters).toContainEqual([
      "purpose",
      "workspace_academic_question_answering",
    ]);
  });

  it("retrieves evidence with the authenticated token and returns validated citations", async () => {
    const provider = {
      answer: vi.fn().mockResolvedValue({
        status: "answered",
        answer: "The midterm covers units 1–3.",
        evidence_ids: [segmentId],
      }),
    };
    const { app, rpc, providerFactory } = createTestApp({ provider });
    const response = await request(app)
      .post("/api/academic-assistant/query")
      .send({ question: "What does the midterm cover?" });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: "answered",
      answer: "The midterm covers units 1–3.",
      citations: [
        {
          document_id: documentId,
          filename: "Biology.pptx",
          content_type: searchResult.content_type,
          locator_type: "slide",
          locator_value: "4",
          excerpt: searchResult.extracted_text,
        },
      ],
    });
    expect(rpc).toHaveBeenCalledWith("search_academic_document_segments", {
      p_query: "What does the midterm cover?",
      p_limit: 8,
    });
    expect(provider.answer).toHaveBeenCalledWith(
      "What does the midterm cover?",
      [
        {
          id: segmentId,
          filename: "Biology.pptx",
          locator_type: "slide",
          locator_value: "4",
          extracted_text: searchResult.extracted_text,
        },
      ],
    );
    expect(providerFactory).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith(
      "consume_academic_assistant_request_limit",
    );
  });

  it("records explicit assistant-purpose consent through the authenticated RPC", async () => {
    const { app, rpc } = createTestApp();
    const response = await request(app)
      .post("/api/academic-assistant/consent")
      .send({ consent_status: "granted" });

    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      "record_academic_workspace_assistant_consent",
      {
        p_disclosure_version: disclosureVersion,
        p_provider_category: "openai",
        p_consent_status: "granted",
      },
    );
  });

  it("allows consent revocation while assistant processing is disabled", async () => {
    const revokedConsent = {
      ...grantedConsent,
      consent_status: "revoked",
      revoked_at: "2026-12-01T01:00:00.000Z",
    };
    const { app, rpc } = createTestApp({
      assistantEnabled: false,
      consentWriteResult: revokedConsent,
    });
    const response = await request(app)
      .post("/api/academic-assistant/consent")
      .send({ consent_status: "revoked" });

    expect(response.status).toBe(200);
    expect(response.body.consent_status).toBe("revoked");
    expect(rpc).toHaveBeenCalledWith(
      "record_academic_workspace_assistant_consent",
      expect.objectContaining({ p_consent_status: "revoked" }),
    );
  });

  it("refuses questions without current assistant consent before retrieval", async () => {
    const { app, rpc, providerFactory } = createTestApp({
      consent: { ...grantedConsent, consent_status: "revoked" },
    });
    const response = await request(app)
      .post("/api/academic-assistant/query")
      .send({ question: "What does the midterm cover?" });

    expect(response.status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it("fails closed when the database request limit cannot be verified", async () => {
    const { app, rpc, providerFactory } = createTestApp({
      requestLimitError: new Error("unavailable"),
    });
    const response = await request(app)
      .post("/api/academic-assistant/query")
      .send({ question: "What does the midterm cover?" });

    expect(response.status).toBe(503);
    expect(response.body.error).toContain(
      "request limit could not be verified",
    );
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it("returns a retry delay and stops before retrieval when a user is rate limited", async () => {
    const { app, rpc, providerFactory } = createTestApp({
      requestLimitResult: [{ allowed: false, retry_after_seconds: 23 }],
    });
    const response = await request(app)
      .post("/api/academic-assistant/query")
      .send({ question: "What does the midterm cover?" });

    expect(response.status).toBe(429);
    expect(response.headers["retry-after"]).toBe("23");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it("rechecks consent after retrieval before sending excerpts to the provider", async () => {
    const provider = { answer: vi.fn() };
    const { app, rpc, providerFactory } = createTestApp({
      consentReads: [
        grantedConsent,
        { ...grantedConsent, consent_status: "revoked" },
      ],
      provider,
    });
    const response = await request(app)
      .post("/api/academic-assistant/query")
      .send({ question: "What does the midterm cover?" });

    expect(response.status).toBe(409);
    expect(rpc).toHaveBeenCalledWith("search_academic_document_segments", {
      p_query: "What does the midterm cover?",
      p_limit: 8,
    });
    expect(providerFactory).not.toHaveBeenCalled();
    expect(provider.answer).not.toHaveBeenCalled();
  });

  it("rejects provider citations that were not in the retrieved evidence", async () => {
    const provider = {
      answer: vi.fn().mockResolvedValue({
        status: "answered",
        answer: "Unsupported answer.",
        evidence_ids: ["55555555-5555-4555-8555-555555555555"],
      }),
    };
    const { app } = createTestApp({ provider });
    const response = await request(app)
      .post("/api/academic-assistant/query")
      .send({ question: "What does the midterm cover?" });

    expect(response.status).toBe(502);
    expect(response.body).toEqual({
      error:
        "The assistant response did not contain verifiable source citations.",
    });
  });

  it("returns a generic error when the provider fails", async () => {
    const provider = {
      answer: vi.fn().mockRejectedValue(new Error("provider secret details")),
    };
    const { app } = createTestApp({ provider });
    const response = await request(app)
      .post("/api/academic-assistant/query")
      .send({ question: "What does the midterm cover?" });

    expect(response.status).toBe(502);
    expect(response.body.error).toBe(
      "The assistant could not produce a verified response. Please try again.",
    );
    expect(JSON.stringify(response.body)).not.toContain(
      "provider secret details",
    );
  });

  it("accepts conflict responses only when citations represent separate documents", async () => {
    const conflictingResult = {
      ...searchResult,
      id: "55555555-5555-4555-8555-555555555555",
      document_id: "66666666-6666-4666-8666-666666666666",
      filename: "Course calendar.pdf",
      content_type: "application/pdf",
      unit_type: "page",
      unit_count: 3,
      locator_type: "page",
      locator_value: "2",
      extracted_text: "The midterm is scheduled for May 9.",
    };
    const provider = {
      answer: vi.fn().mockResolvedValue({
        status: "conflicting_evidence",
        answer: "The sources disagree about the midterm date.",
        evidence_ids: [segmentId, conflictingResult.id],
      }),
    };
    const { app } = createTestApp({
      searchResults: [searchResult, conflictingResult],
      provider,
    });
    const response = await request(app)
      .post("/api/academic-assistant/query")
      .send({ question: "When is the midterm?" });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("conflicting_evidence");
    expect(response.body.citations).toHaveLength(2);
  });

  it("returns an explicit abstention without calling the provider when search is empty", async () => {
    const provider = { answer: vi.fn() };
    const { app, providerFactory } = createTestApp({
      searchResults: [],
      provider,
    });
    const response = await request(app)
      .post("/api/academic-assistant/query")
      .send({ question: "What does the midterm cover?" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: "insufficient_evidence",
      citations: [],
    });
    expect(providerFactory).not.toHaveBeenCalled();
    expect(provider.answer).not.toHaveBeenCalled();
  });
});
