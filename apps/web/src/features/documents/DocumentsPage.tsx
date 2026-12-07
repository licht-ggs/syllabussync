import { useCallback, useEffect, useState } from "react";
import {
  academicWorkspaceSchema,
  aiProcessingStatusSchema,
  documentLibrarySchema,
  documentPageListSchema,
  type AcademicDocument,
  type AcademicDocumentPage,
  type AiProcessingStatus,
  type DocumentLibraryItem,
  type Subject,
} from "@syllabussync/shared";
import { apiUrl } from "../../lib/api";
import { useAuth } from "../auth/useAuth";
import { useNavigate } from "react-router-dom";

const PDF_CONTENT_TYPE = "application/pdf";
const PPTX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const ACADEMIC_MATERIAL_ACCEPT =
  "application/pdf,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,.pptx";

function getDocumentContentType(file: File) {
  const filename = file.name.toLowerCase();
  if (
    filename.endsWith(".pdf") &&
    (!file.type || file.type === PDF_CONTENT_TYPE)
  )
    return PDF_CONTENT_TYPE;
  if (
    filename.endsWith(".pptx") &&
    (!file.type ||
      file.type === PPTX_CONTENT_TYPE ||
      file.type === "application/zip")
  )
    return PPTX_CONTENT_TYPE;
  return null;
}

async function readError(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  return body?.error ?? fallback;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

async function computeSha256Hex(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function DocumentsPage() {
  const navigate = useNavigate();
  const { client, session } = useAuth();
  const accessToken = session?.access_token;
  const [documents, setDocuments] = useState<DocumentLibraryItem[]>([]);
  const [selectedPages, setSelectedPages] = useState<
    Record<string, AcademicDocumentPage[]>
  >({});
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [busyDocumentId, setBusyDocumentId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [subjectLoadError, setSubjectLoadError] = useState<string | null>(null);
  const [aiProcessingError, setAiProcessingError] = useState<string | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [aiProcessingStatus, setAiProcessingStatus] =
    useState<AiProcessingStatus | null>(null);

  const loadDocuments = useCallback(async () => {
    if (!accessToken) throw new Error("Your session is unavailable.");
    const headers = { Authorization: `Bearer ${accessToken}` };
    const [documentsResponse, workspaceData, aiStatusData] = await Promise.all([
      fetch(apiUrl("/api/documents"), { headers }),
      fetch(apiUrl("/api/academic/workspace"), { headers })
        .then(async (response) => {
          if (!response.ok) return null;
          const parsed = academicWorkspaceSchema.safeParse(
            await response.json(),
          );
          return parsed.success ? parsed.data : null;
        })
        .catch(() => null),
      fetch(apiUrl("/api/documents/ai-processing/status"), { headers })
        .then(async (response) => {
          if (!response.ok) return null;
          const parsed = aiProcessingStatusSchema.safeParse(
            await response.json(),
          );
          return parsed.success ? parsed.data : null;
        })
        .catch(() => null),
    ]);
    if (workspaceData) {
      setSubjects(workspaceData.subjects);
      setSubjectLoadError(null);
    } else {
      setSubjects([]);
      setSubjectLoadError(
        "Your subjects could not be loaded. You can still upload without assigning one.",
      );
    }
    if (aiStatusData) {
      setAiProcessingStatus(aiStatusData);
      setAiProcessingError(null);
    } else {
      setAiProcessingStatus(null);
      setAiProcessingError("AI processing settings are currently unavailable.");
    }
    if (!documentsResponse.ok)
      throw new Error(
        await readError(documentsResponse, "Documents could not be loaded."),
      );
    const parsedDocuments = documentLibrarySchema.safeParse(
      await documentsResponse.json(),
    );
    if (!parsedDocuments.success)
      throw new Error("The document library response was invalid.");
    setDocuments(parsedDocuments.data);
  }, [accessToken]);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorMessage(null);
    void loadDocuments()
      .catch((error: unknown) => {
        if (active)
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "The document library could not be loaded.",
          );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadDocuments]);

  const hasActiveProcessing = documents.some(
    (document) =>
      document.processing_status === "queued" ||
      document.processing_status === "processing",
  );
  const activeSubjects = subjects.filter((subject) => subject.is_active);

  useEffect(() => {
    if (!hasActiveProcessing) return;
    const interval = window.setInterval(() => {
      void loadDocuments().catch(() => undefined);
    }, 4_000);
    return () => window.clearInterval(interval);
  }, [hasActiveProcessing, loadDocuments]);

  async function updateAiConsent(consentStatus: "granted" | "revoked") {
    if (!accessToken) return;
    setErrorMessage(null);
    setNotice(null);
    try {
      const response = await fetch(apiUrl("/api/documents/ai-processing/consent"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ consent_status: consentStatus }),
      });
      if (!response.ok)
        throw new Error(
          await readError(
            response,
            "AI processing consent could not be updated.",
          ),
        );
      await loadDocuments();
      setNotice(
        consentStatus === "granted"
          ? "Consent saved. AI extraction can use this document only after page text extraction succeeds."
          : "AI processing consent revoked. No future document processing will send page text to OpenAI.",
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "AI processing consent could not be updated.",
      );
    }
  }

  async function uploadDocument(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || !file) {
      setErrorMessage("Choose a PDF or PowerPoint file to upload.");
      return;
    }
    const contentType = getDocumentContentType(file);
    if (!contentType) {
      setErrorMessage("Choose a valid PDF or PowerPoint file.");
      return;
    }
    if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) {
      setErrorMessage("Choose a document up to 20 MiB.");
      return;
    }
    setIsUploading(true);
    setErrorMessage(null);
    setNotice(null);
    try {
      let uploaded: AcademicDocument;
      if (client) {
        const sha256 = await computeSha256Hex(file);
        const prepareResponse = await fetch(
          apiUrl("/api/documents/prepare-upload"),
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              filename: file.name,
              content_type: contentType,
              file_size: file.size,
              sha256,
              unit_count: 1,
              subject_id: selectedSubjectId || null,
            }),
          },
        );
        if (!prepareResponse.ok)
          throw new Error(
            await readError(
              prepareResponse,
              "The academic material could not be uploaded.",
            ),
          );
        const prepared = (await prepareResponse.json()) as {
          document: AcademicDocument;
          storage_bucket: string;
          storage_path: string;
        };
        const { error: storageError } = await client.storage
          .from(prepared.storage_bucket)
          .upload(prepared.storage_path, file, {
            contentType,
            upsert: false,
          });
        if (storageError) {
          await fetch(
            apiUrl(`/api/documents/${prepared.document.id}/complete-upload`),
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ status: "upload_failed" }),
            },
          ).catch(() => null);
          throw new Error(
            "The document could not be stored. You can delete this failed upload and try again.",
          );
        }
        const completeResponse = await fetch(
          apiUrl(`/api/documents/${prepared.document.id}/complete-upload`),
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ status: "uploaded" }),
          },
        );
        if (!completeResponse.ok)
          throw new Error(
            await readError(
              completeResponse,
              "The file was stored, but its status could not be confirmed. Refresh your document list before retrying.",
            ),
          );
        uploaded = (await completeResponse.json()) as AcademicDocument;
      } else {
        const response = await fetch(apiUrl("/api/documents"), {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": contentType,
            "X-Document-Filename": encodeURIComponent(file.name),
            ...(selectedSubjectId
              ? { "X-Subject-Id": selectedSubjectId }
              : {}),
          },
          body: file,
        });
        if (!response.ok)
          throw new Error(
            await readError(
              response,
              "The academic material could not be uploaded.",
            ),
          );
        uploaded = (await response.json()) as AcademicDocument;
      }
      setFile(null);
      const input = document.getElementById(
        "academic-material",
      ) as HTMLInputElement | null;
      if (input) input.value = "";
      setNotice(
        uploaded.processing_status === "queued"
          ? "Academic material uploaded. Text extraction is queued."
          : "Academic material uploaded. Start text extraction from the document list.",
      );
      await loadDocuments();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "The academic material could not be uploaded.",
      );
    } finally {
      setIsUploading(false);
    }
  }

  async function openDocument(item: AcademicDocument) {
    if (!accessToken) return;
    const isPdf = item.content_type === PDF_CONTENT_TYPE;
    const openedWindow = isPdf ? window.open("about:blank", "_blank") : null;
    if (isPdf && !openedWindow) {
      setErrorMessage("Allow pop-ups to open this PDF.");
      return;
    }
    if (openedWindow) openedWindow.opener = null;
    setBusyDocumentId(item.id);
    setErrorMessage(null);
    try {
      const response = await fetch(apiUrl(`/api/documents/${item.id}/content`), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok)
        throw new Error(
          await readError(response, "The document could not be opened."),
        );
      const objectUrl = URL.createObjectURL(await response.blob());
      if (openedWindow) {
        openedWindow.location.replace(`${objectUrl}#page=1`);
      } else {
        const download = document.createElement("a");
        download.href = objectUrl;
        download.download = item.filename;
        document.body.append(download);
        download.click();
        download.remove();
      }
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (error) {
      openedWindow?.close();
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "The academic material could not be opened.",
      );
    } finally {
      setBusyDocumentId(null);
    }
  }

  async function processDocument(item: DocumentLibraryItem) {
    if (!accessToken) return;
    setBusyDocumentId(item.id);
    setErrorMessage(null);
    setNotice(null);
    try {
      const response = await fetch(apiUrl(`/api/documents/${item.id}/process`), {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok)
        throw new Error(
          await readError(response, "Text extraction could not be started."),
        );
      setNotice("Text extraction has been queued.");
      await loadDocuments();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Text extraction could not be started.",
      );
    } finally {
      setBusyDocumentId(null);
    }
  }

  async function viewExtractedPages(item: DocumentLibraryItem) {
    if (!accessToken) return;
    setBusyDocumentId(item.id);
    setErrorMessage(null);
    try {
      const response = await fetch(apiUrl(`/api/documents/${item.id}/pages`), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok)
        throw new Error(
          await readError(response, "Extracted text could not be loaded."),
        );
      const parsed = documentPageListSchema.safeParse(await response.json());
      if (!parsed.success)
        throw new Error("The extracted page response was invalid.");
      setSelectedPages((current) => ({ ...current, [item.id]: parsed.data }));
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Extracted text could not be loaded.",
      );
    } finally {
      setBusyDocumentId(null);
    }
  }

  async function deleteDocument(item: DocumentLibraryItem) {
    if (
      !accessToken ||
      !window.confirm(`Delete ${item.filename}? This cannot be undone.`)
    )
      return;
    setBusyDocumentId(item.id);
    setErrorMessage(null);
    setNotice(null);
    try {
      const response = await fetch(apiUrl(`/api/documents/${item.id}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok)
        throw new Error(
          await readError(response, "The document could not be deleted."),
        );
      setDocuments((current) =>
        current.filter((document) => document.id !== item.id),
      );
      setNotice("Document deleted.");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "The document could not be deleted.",
      );
      await loadDocuments().catch(() => undefined);
    } finally {
      setBusyDocumentId(null);
    }
  }

  async function retryUpload(
    item: AcademicDocument,
    retryFile: File | undefined,
  ) {
    if (!accessToken || !retryFile) return;
    const contentType = getDocumentContentType(retryFile);
    if (!contentType || contentType !== item.content_type) {
      setErrorMessage("Choose the original document format to retry upload.");
      return;
    }
    if (retryFile.size < 1 || retryFile.size > MAX_UPLOAD_BYTES) {
      setErrorMessage("Choose a document up to 20 MiB.");
      return;
    }
    setBusyDocumentId(item.id);
    setErrorMessage(null);
    try {
      let parsed: AcademicDocument;
      if (client) {
        const sha256 = await computeSha256Hex(retryFile);
        const prepareResponse = await fetch(
          apiUrl(`/api/documents/${item.id}/prepare-retry-upload`),
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              content_type: contentType,
              file_size: retryFile.size,
              sha256,
            }),
          },
        );
        if (!prepareResponse.ok)
          throw new Error(
            await readError(prepareResponse, "The upload could not be retried."),
          );
        const prepared = (await prepareResponse.json()) as {
          storage_bucket: string;
          storage_path: string;
        };
        const { error: storageError } = await client.storage
          .from(prepared.storage_bucket)
          .upload(prepared.storage_path, retryFile, {
            contentType,
            upsert: false,
          });
        if (storageError)
          throw new Error("The document is still unavailable. Retry later.");
        const completeResponse = await fetch(
          apiUrl(`/api/documents/${item.id}/complete-upload`),
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ status: "uploaded" }),
          },
        );
        if (!completeResponse.ok)
          throw new Error(
            await readError(
              completeResponse,
              "The file was stored, but its status could not be confirmed.",
            ),
          );
        parsed = (await completeResponse.json()) as AcademicDocument;
      } else {
        const response = await fetch(
          apiUrl(`/api/documents/${item.id}/retry-upload`),
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": contentType,
            },
            body: retryFile,
          },
        );
        if (!response.ok)
          throw new Error(
            await readError(response, "The upload could not be retried."),
          );
        parsed = (await response.json()) as AcademicDocument;
      }
      setDocuments((current) =>
        current.map((document) =>
          document.id === item.id ? { ...document, ...parsed } : document,
        ),
      );
      setNotice("Academic material upload completed.");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "The upload could not be retried.",
      );
    } finally {
      setBusyDocumentId(null);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
            Academic materials
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Upload private PDFs or PowerPoint presentations. Text extraction
            runs locally; text inside slide images is not indexed.
          </p>
        </header>

        {errorMessage && (
          <p
            className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
            role="alert"
          >
            {errorMessage}
          </p>
        )}
        {notice && (
          <p
            className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"
            role="status"
          >
            {notice}
          </p>
        )}

        {aiProcessingStatus && (
          <section
            aria-labelledby="ai-processing-consent-heading"
            className="rounded-xl border border-indigo-200 bg-indigo-50 p-5"
          >
            <h2
              className="font-semibold text-indigo-950"
              id="ai-processing-consent-heading"
            >
              AI requirement extraction
            </h2>
            {aiProcessingStatus.enabled ? (
              <>
                <p className="mt-2 text-sm text-indigo-950">
                  OpenAI ({aiProcessingStatus.model}) will receive only
                  extracted page text for the syllabus workflow. It does not
                  receive the PDF file directly. AI suggestions remain
                  review-only; your submitted date, subject, and task approval
                  decisions are never automatic.
                </p>
                <p className="mt-2 text-xs text-indigo-900">
                  Disclosure: {aiProcessingStatus.disclosure_version}
                </p>
                {aiProcessingStatus.consent_status === "granted" ? (
                  <button
                    className="mt-4 min-h-11 rounded-lg border border-indigo-300 bg-white px-4 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-100"
                    onClick={() => void updateAiConsent("revoked")}
                    type="button"
                  >
                    Revoke AI processing consent
                  </button>
                ) : (
                  <button
                    className="mt-4 min-h-11 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800"
                    onClick={() => void updateAiConsent("granted")}
                    type="button"
                  >
                    I consent to OpenAI processing extracted page text
                  </button>
                )}
              </>
            ) : (
              <p className="mt-2 text-sm text-indigo-950">
                External AI processing is currently disabled. PDF text
                extraction and manual task entry remain available.
              </p>
            )}
          </section>
        )}
        {aiProcessingError && (
          <section
            aria-labelledby="ai-processing-consent-heading"
            className="rounded-xl border border-amber-200 bg-amber-50 p-5"
          >
            <h2
              className="font-semibold text-amber-950"
              id="ai-processing-consent-heading"
            >
              AI requirement extraction
            </h2>
            <p className="mt-2 text-sm text-amber-950" role="status">
              {aiProcessingError} Document listing and subject selection are
              still available.
            </p>
          </section>
        )}

        <section
          aria-labelledby="upload-material-heading"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <h2
            className="text-lg font-semibold text-slate-900"
            id="upload-material-heading"
          >
            Upload academic material
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            PDF and PPTX files up to 20 MB and 200 pages or slides are
            supported. Your material stays private and can be deleted at any
            time.
          </p>
          <form
            className="mt-4 grid gap-4 sm:grid-cols-2"
            onSubmit={(event) => void uploadDocument(event)}
          >
            <label
              className="grid gap-1 text-sm font-medium text-slate-700 sm:col-span-2"
              htmlFor="academic-material"
            >
              PDF or PPTX file
              <input
                accept={ACADEMIC_MATERIAL_ACCEPT}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                id="academic-material"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                required
                type="file"
              />
            </label>
            <label
              className="grid gap-1 text-sm font-medium text-slate-700"
              htmlFor="syllabus-subject"
            >
              Subject (optional)
              <select
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                id="syllabus-subject"
                onChange={(event) => setSelectedSubjectId(event.target.value)}
                value={selectedSubjectId}
                aria-describedby={
                  subjectLoadError ||
                  (!isLoading && activeSubjects.length === 0)
                    ? "subject-availability-help"
                    : undefined
                }
              >
                <option value="">Choose later</option>
                {activeSubjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                  </option>
                ))}
              </select>
            </label>
            {(subjectLoadError ||
              (!isLoading && activeSubjects.length === 0)) && (
              <p
                className="text-sm text-slate-600 sm:col-span-2"
                id="subject-availability-help"
                role="status"
              >
                {subjectLoadError ??
                  "No active subjects are available. You can still upload without one."}{" "}
                <button
                  className="font-semibold text-indigo-700 underline"
                  onClick={() => navigate("/academic-workspace")}
                  type="button"
                >
                  Open Academic Workspace
                </button>
              </p>
            )}
            <div className="flex items-end">
              <button
                className="w-full rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60 sm:w-auto"
                disabled={isUploading}
                type="submit"
              >
                {isUploading ? "Uploading…" : "Upload material"}
              </button>
            </div>
          </form>
        </section>

        <section
          aria-labelledby="document-list-heading"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <h2
            className="text-lg font-semibold text-slate-900"
            id="document-list-heading"
          >
            Your materials
          </h2>
          {isLoading ? (
            <p className="mt-4 text-sm text-slate-600" role="status">
              Loading documents…
            </p>
          ) : documents.length === 0 ? (
            <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
              You haven’t uploaded academic materials yet.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-200">
              {documents.map((item) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0"
                  key={item.id}
                >
                  <div className="min-w-0">
                    <p className="break-words font-medium text-slate-900">
                      {item.filename}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {item.unit_count}{" "}
                      {item.unit_type === "page" ? "pages" : "slides"} ·{" "}
                      {(item.file_size / (1024 * 1024)).toFixed(1)} MB ·{" "}
                      {new Date(item.created_at).toLocaleDateString()}
                    </p>
                    <p className="mt-1 text-xs text-slate-600" role="status">
                      {item.processing_status === "uploaded"
                        ? "Uploaded · text extraction not started"
                        : item.processing_status.replaceAll("_", " ")}
                    </p>
                    {(item.processing_status === "queued" ||
                      item.processing_status === "processing") && (
                      <div className="mt-2 max-w-sm">
                        <div
                          aria-label={`Text extraction progress for ${item.filename}`}
                          aria-valuemax={100}
                          aria-valuemin={0}
                          aria-valuenow={item.processing_progress_percent ?? 0}
                          className="h-2 overflow-hidden rounded bg-slate-200"
                          role="progressbar"
                        >
                          <div
                            className="h-full bg-indigo-600 transition-all"
                            style={{
                              width: `${item.processing_progress_percent ?? 0}%`,
                            }}
                          />
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {item.processing_progress_percent ?? 0}% complete
                        </p>
                      </div>
                    )}
                    {item.processing_error_code && (
                      <p className="mt-1 text-xs text-amber-700">
                        Processing needs attention (
                        {item.processing_error_code.replaceAll("_", " ")}).
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {item.processing_status === "upload_failed" ? (
                      <label className="cursor-pointer rounded-lg border border-indigo-300 px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
                        Retry upload
                        <input
                          accept={ACADEMIC_MATERIAL_ACCEPT}
                          className="sr-only"
                          disabled={busyDocumentId === item.id}
                          onChange={(event) =>
                            void retryUpload(item, event.target.files?.[0])
                          }
                          type="file"
                        />
                      </label>
                    ) : (
                      <>
                        <button
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                          disabled={
                            busyDocumentId === item.id ||
                            ["uploading", "deletion_pending"].includes(
                              item.processing_status,
                            )
                          }
                          onClick={() => void openDocument(item)}
                          type="button"
                        >
                          {busyDocumentId === item.id
                            ? "Working…"
                            : item.content_type === PDF_CONTENT_TYPE
                              ? "Open PDF"
                              : "Download PPTX"}
                        </button>
                        {(item.processing_status === "uploaded" ||
                          item.processing_status === "processing_failed") && (
                          <button
                            className="rounded-lg border border-indigo-300 px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60"
                            disabled={busyDocumentId === item.id}
                            onClick={() => void processDocument(item)}
                            type="button"
                          >
                            {item.processing_status === "processing_failed"
                              ? "Retry extraction"
                              : "Extract text"}
                          </button>
                        )}
                        {item.content_type === PDF_CONTENT_TYPE &&
                          (item.processing_status === "text_extracted" ||
                            item.processing_status === "processing_failed") && (
                            <>
                              <button
                                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                                disabled={busyDocumentId === item.id}
                                onClick={() => void viewExtractedPages(item)}
                                type="button"
                              >
                                View page text
                              </button>
                              <button
                                className="rounded-lg border border-indigo-300 px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                                onClick={() =>
                                  navigate(`/documents/${item.id}/review`)
                                }
                                type="button"
                              >
                                Review requirements
                              </button>
                            </>
                          )}
                      </>
                    )}
                    <button
                      className="rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                      disabled={busyDocumentId === item.id}
                      onClick={() => void deleteDocument(item)}
                      type="button"
                    >
                      Delete
                    </button>
                  </div>
                  {selectedPages[item.id] && (
                    <div className="w-full basis-full rounded-lg bg-slate-50 p-4">
                      <h3 className="font-semibold text-slate-800">
                        Extracted page text
                      </h3>
                      <div className="mt-3 space-y-4">
                        {(selectedPages[item.id] ?? []).map((page) => (
                          <section key={page.page_number}>
                            <h4 className="text-sm font-medium text-slate-700">
                              Page {page.page_number}
                            </h4>
                            <p className="text-xs text-slate-500">
                              {page.extraction_method.replaceAll("_", " ")} ·{" "}
                              {page.extraction_status}
                            </p>
                            <pre className="mt-1 whitespace-pre-wrap break-words font-sans text-sm text-slate-800">
                              {page.extracted_text ||
                                "No text found on this page."}
                            </pre>
                          </section>
                        ))}
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
