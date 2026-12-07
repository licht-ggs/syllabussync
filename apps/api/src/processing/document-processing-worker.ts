import { createHash } from "node:crypto";
import { createDocumentWorkerClient } from "../services/supabase.js";
import {
  createLocalEnglishOcr,
  extractPdfPages,
  type OcrPage,
} from "./pdf-processing.js";
import { env } from "../config/env.js";
import { createOpenAiRequirementProvider } from "./openai-requirement-provider.js";
import {
  extractRequirementCandidates,
  type RequirementExtractionProvider,
} from "./requirement-extraction.js";
import { extractPptxSlides } from "./pptx-processing.js";
import { createDocumentSegments } from "./document-segments.js";

const BUCKET = "academic-documents";
const POLL_INTERVAL_MS = 5_000;

type ProcessingJob = {
  id: string;
  document_id: string;
  owner_id: string;
  generation: number;
  attempt_count: number;
  storage_path: string;
  file_size: number;
  sha256: string;
  page_count: number;
};

type ProcessingClient = ReturnType<typeof createDocumentWorkerClient>;
type OcrEngine = Awaited<ReturnType<typeof createLocalEnglishOcr>>;

function getErrorCode(error: unknown) {
  const allowed = [
    "source_unavailable",
    "invalid_pdf",
    "invalid_pptx",
    "page_limit_exceeded",
    "unit_limit_exceeded",
    "text_limit_exceeded",
    "render_failed",
    "ocr_failed",
    "partial_page_failure",
    "provider_unavailable",
    "provider_output_invalid",
    "provider_timeout",
    "consent_required",
    "worker_error",
  ];
  if (error instanceof DOMException && error.name === "AbortError")
    return "provider_timeout";
  if (error instanceof TypeError) return "provider_unavailable";
  if (error instanceof SyntaxError) return "provider_output_invalid";
  if (error instanceof Error && error.message === "provider_output_invalid")
    return "provider_output_invalid";
  if (error instanceof Error && error.message === "consent_required")
    return "consent_required";
  if (
    error instanceof Error &&
    (error.message.startsWith("provider_http_") ||
      error.message === "provider_empty_output")
  )
    return "provider_unavailable";
  if (error instanceof Error && allowed.includes(error.message))
    return error.message;
  return "worker_error";
}

export function createDocumentProcessingWorker(
  client: ProcessingClient = createDocumentWorkerClient(),
  options: {
    pollIntervalMs?: number;
    ocrFactory?: () => Promise<OcrEngine>;
    providerFactory?: () => RequirementExtractionProvider | null;
    disclosureVersion?: string;
    onError?: (error: unknown) => void;
  } = {},
) {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const interval = options.pollIntervalMs ?? POLL_INTERVAL_MS;
  const ocrFactory = options.ocrFactory ?? createLocalEnglishOcr;
  const disclosureVersion =
    options.disclosureVersion ?? env.AI_DISCLOSURE_VERSION;
  const providerFactory =
    options.providerFactory ??
    (() => {
      if (
        env.AI_EXTRACTION_ENABLED !== "true" ||
        !env.OPENAI_API_KEY ||
        env.OPENAI_DATA_RETENTION_MODE === "none"
      )
        return null;
      return createOpenAiRequirementProvider({
        apiKey: env.OPENAI_API_KEY,
        model: env.OPENAI_MODEL,
        baseUrl: env.OPENAI_BASE_URL,
      });
    });

  async function runOnce(): Promise<boolean> {
    const { data, error } = await client.rpc(
      "claim_academic_document_processing_job",
    );
    if (error) throw new Error("Unable to claim a document processing job.");
    const job = (Array.isArray(data) ? data[0] : data) as ProcessingJob | null;
    if (!job) return false;

    const engines: OcrEngine[] = [];
    const ocrPage: OcrPage = async (image) => {
      engines[0] ??= await ocrFactory();
      return engines[0].recognize(image);
    };
    try {
      const download = await client.storage
        .from(BUCKET)
        .download(job.storage_path);
      if (download.error || !download.data)
        throw new Error("source_unavailable");
      const bytes = Buffer.from(await download.data.arrayBuffer());
      if (
        bytes.length !== job.file_size ||
        createHash("sha256").update(bytes).digest("hex") !== job.sha256
      ) {
        throw new Error("source_unavailable");
      }

      let hasFailedPage = false;
      if (job.storage_path.toLowerCase().endsWith(".pptx")) {
        const slides = extractPptxSlides(bytes);
        if (slides.length !== job.page_count) throw new Error("invalid_pptx");
        const segments = createDocumentSegments(
          slides
            .filter((slide) => slide.is_visible)
            .map((slide) => ({
              unit_number: slide.slide_number,
              extracted_text: slide.extracted_text,
            })),
          "slide",
        );
        const saved = await client.rpc("save_academic_document_segments", {
          p_job_id: job.id,
          p_segments: segments,
        });
        if (saved.error)
          throw new Error(
            saved.error.code === "P0002" ? "source_unavailable" : "worker_error",
          );
      } else if (job.storage_path.toLowerCase().endsWith(".pdf")) {
        const pages = await extractPdfPages(
          bytes,
          ocrPage,
          async (completed, total) => {
            const progress = Math.min(99, Math.floor((completed / total) * 95));
            const update = await client.rpc(
              "update_academic_document_processing_progress",
              {
                p_job_id: job.id,
                p_progress_percent: progress,
              },
            );
            if (update.error) throw new Error("worker_error");
          },
        );
        if (pages.length !== job.page_count) throw new Error("invalid_pdf");

        const savedPages = await client.rpc(
          "save_academic_document_processing_pages",
          {
            p_job_id: job.id,
            p_pages: pages,
          },
        );
        if (savedPages.error)
          throw new Error(
            savedPages.error.code === "P0002"
              ? "source_unavailable"
              : "worker_error",
          );

        const savedSegments = await client.rpc(
          "save_academic_document_segments",
          {
            p_job_id: job.id,
            p_segments: createDocumentSegments(
              pages.map((page) => ({
                unit_number: page.page_number,
                extracted_text: page.extracted_text,
              })),
              "page",
            ),
          },
        );
        if (savedSegments.error)
          throw new Error(
            savedSegments.error.code === "P0002"
              ? "source_unavailable"
              : "worker_error",
          );

        const provider = providerFactory();
        if (provider) {
          const consentResult = await client
            .from("academic_ai_processing_consents")
            .select("consent_status, disclosure_version, provider_category")
            .eq("owner_id", job.owner_id)
            .eq("purpose", "syllabus_requirement_extraction")
            .eq("provider_category", "openai")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(1)
            .maybeSingle();
          const consent = consentResult.data as {
            consent_status: "granted" | "revoked";
            disclosure_version: string;
            provider_category: "openai";
          } | null;
          if (
            !consentResult.error &&
            consent?.consent_status === "granted" &&
            consent.disclosure_version === disclosureVersion &&
            consent.provider_category === "openai"
          ) {
            try {
              const extracted = await extractRequirementCandidates(
                pages.map((page) => ({
                  page_number: page.page_number,
                  extracted_text: page.extracted_text,
                  extraction_status:
                    page.extraction_status === "completed"
                      ? "extracted"
                      : page.extraction_status,
                })),
                provider,
              );
              const candidatesSaved = await client.rpc(
                "save_academic_document_requirement_candidates",
                {
                  p_job_id: job.id,
                  p_provider: extracted.providerId,
                  p_model: extracted.modelId,
                  p_candidates: extracted.candidates,
                },
              );
              if (candidatesSaved.error)
                throw new Error("provider_output_invalid");
            } catch (error) {
              if (
                error instanceof Error &&
                (error.message.includes("did not match") ||
                  error.message.includes("evidence does not match") ||
                  error.message.includes("No extracted source pages"))
              )
                throw new Error("provider_output_invalid");
              throw error;
            }
          }
        }

        hasFailedPage = pages.some(
          (page) => page.extraction_status !== "completed",
        );
      } else {
        throw new Error("source_unavailable");
      }

      const completed = await client.rpc(
        "complete_academic_document_processing",
        {
          p_job_id: job.id,
          p_success: !hasFailedPage,
          p_error_code: hasFailedPage ? "partial_page_failure" : null,
        },
      );
      if (completed.error) throw new Error("worker_error");
    } catch (error) {
      const completion = await client.rpc(
        "complete_academic_document_processing",
        {
          p_job_id: job.id,
          p_success: false,
          p_error_code: getErrorCode(error),
        },
      );
      if (completion.error)
        throw new Error("Unable to record document processing failure.");
    } finally {
      await engines[0]?.terminate();
    }
    return true;
  }

  async function poll() {
    if (stopped) return;
    try {
      const processed = await runOnce();
      if (processed) {
        void poll();
        return;
      }
    } catch (error) {
      options.onError?.(error);
    }
    if (!stopped) timer = setTimeout(() => void poll(), interval);
  }

  return {
    runOnce,
    start() {
      stopped = false;
      void poll();
    },
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
