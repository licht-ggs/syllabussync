import {
  academicAssistantAnswerSchema,
  academicAssistantStatusSchema,
  type AcademicAssistantAnswer,
  type AcademicAssistantStatus,
} from "@syllabussync/shared";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiUrl } from "../../lib/api";
import { useAuth } from "../auth/useAuth";

async function readError(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  return body?.error ?? fallback;
}

export function AcademicAssistantPage() {
  const { session } = useAuth();
  const accessToken = session?.access_token;
  const [status, setStatus] = useState<AcademicAssistantStatus | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AcademicAssistantAnswer | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingConsent, setIsSavingConsent] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    if (!accessToken) throw new Error("Your session is unavailable.");
    const response = await fetch(apiUrl("/api/academic-assistant/status"), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok)
      throw new Error(
        await readError(
          response,
          "Academic assistant status could not be loaded.",
        ),
      );
    const parsed = academicAssistantStatusSchema.safeParse(
      await response.json(),
    );
    if (!parsed.success)
      throw new Error("Academic assistant status was invalid.");
    setStatus(parsed.data);
  }, [accessToken]);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorMessage(null);
    void loadStatus()
      .catch((error: unknown) => {
        if (active)
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Academic assistant status could not be loaded.",
          );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadStatus]);

  async function updateConsent(consentStatus: "granted" | "revoked") {
    if (!accessToken) return;
    setIsSavingConsent(true);
    setErrorMessage(null);
    setAnswer(null);
    try {
      const response = await fetch(apiUrl("/api/academic-assistant/consent"), {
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
            "Academic assistant consent could not be updated.",
          ),
        );
      await loadStatus();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Academic assistant consent could not be updated.",
      );
    } finally {
      setIsSavingConsent(false);
    }
  }

  async function askQuestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || !status?.enabled || status.consent_status !== "granted")
      return;
    setIsAsking(true);
    setErrorMessage(null);
    setAnswer(null);
    try {
      const response = await fetch(apiUrl("/api/academic-assistant/query"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ question }),
      });
      if (!response.ok)
        throw new Error(
          await readError(response, "Your question could not be answered."),
        );
      const parsed = academicAssistantAnswerSchema.safeParse(
        await response.json(),
      );
      if (!parsed.success)
        throw new Error("The academic assistant returned an invalid answer.");
      setAnswer(parsed.data);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Your question could not be answered.",
      );
    } finally {
      setIsAsking(false);
    }
  }

  const canAsk =
    status?.enabled === true && status.consent_status === "granted";

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
            Academic assistant
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Ask questions across your uploaded academic materials. Answers use
            retrieved evidence from your workspace and show the source location.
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

        {isLoading ? (
          <p
            className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600"
            role="status"
          >
            Loading academic assistant…
          </p>
        ) : status ? (
          <>
            <section
              aria-labelledby="assistant-privacy-heading"
              className="rounded-xl border border-indigo-200 bg-indigo-50 p-5"
            >
              <h2
                className="font-semibold text-indigo-950"
                id="assistant-privacy-heading"
              >
                Private workspace search with optional OpenAI processing
              </h2>
              <p className="mt-2 text-sm text-indigo-950">
                Search is limited to materials uploaded by your account across
                subjects and periods. The assistant has no internet or external
                search access. When enabled, your question, relevant excerpts,
                and source labels—not entire documents—are sent to OpenAI to
                answer questions about your academic materials. Citations
                identify the original file and page or slide.
              </p>
              <p className="mt-2 text-sm text-indigo-950">
                The purpose is to answer your questions about your academic
                materials. OpenAI states API data is not used to train models by
                default.{" "}
                {status.data_retention_mode === "standard" ? (
                  <>
                    With standard OpenAI API data controls, content may be
                    retained in abuse-monitoring logs for up to 30 days.
                  </>
                ) : status.data_retention_mode === null ? (
                  <>
                    If enabled with standard OpenAI API data controls, content
                    may be retained in abuse-monitoring logs for up to 30 days.
                  </>
                ) : (
                  <>
                    This deployment declares{" "}
                    {status.data_retention_mode === "zdr"
                      ? "Zero Data Retention"
                      : "Modified Abuse Monitoring"}
                    . These controls require OpenAI approval and may have
                    feature-specific limitations; this setting cannot verify
                    provider-side eligibility or retention exceptions.
                  </>
                )}{" "}
                Requests set <code>store=false</code>, which does not by itself
                remove abuse-monitoring retention. Revoking consent blocks
                future requests but cannot recall information already sent.
              </p>
              <p className="mt-2 text-xs text-indigo-900">
                Disclosure: {status.disclosure_version} · Model: {status.model}
              </p>
              {status.data_retention_mode && (
                <p className="mt-1 text-xs text-indigo-900">
                  Deployment-declared provider retention mode:{" "}
                  {status.data_retention_mode === "zdr"
                    ? "Zero Data Retention"
                    : status.data_retention_mode === "modified_abuse_monitoring"
                      ? "Modified Abuse Monitoring"
                      : "Standard OpenAI API data controls"}
                  .
                </p>
              )}
              {!status.enabled && (
                <p className="mt-3 text-sm font-medium text-indigo-950">
                  External assistant processing is disabled. Your uploaded
                  materials and local text extraction remain available.
                </p>
              )}
              {status.consent_status === "granted" ? (
                <button
                  className="mt-4 min-h-11 rounded-lg border border-indigo-300 bg-white px-4 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-60"
                  disabled={isSavingConsent || isAsking}
                  onClick={() => void updateConsent("revoked")}
                  type="button"
                >
                  {isSavingConsent
                    ? "Saving…"
                    : "Revoke assistant processing consent"}
                </button>
              ) : status.enabled ? (
                <>
                  <p className="mt-3 text-sm text-indigo-950">
                    You must grant separate consent before question text or
                    retrieved excerpts are sent to the configured provider. This
                    consent does not approve AI-extracted requirements or create
                    tasks.
                  </p>
                  <button
                    className="mt-4 min-h-11 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
                    disabled={isSavingConsent}
                    onClick={() => void updateConsent("granted")}
                    type="button"
                  >
                    {isSavingConsent
                      ? "Saving…"
                      : "I consent to workspace assistant processing"}
                  </button>
                </>
              ) : null}
            </section>

            <section
              aria-labelledby="assistant-question-heading"
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
            >
              <h2
                className="text-lg font-semibold text-slate-900"
                id="assistant-question-heading"
              >
                Ask about your materials
              </h2>
              <form className="mt-4 space-y-3" onSubmit={askQuestion}>
                <label
                  className="grid gap-1 text-sm font-medium text-slate-700"
                  htmlFor="academic-question"
                >
                  Question
                  <textarea
                    className="min-h-28 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    id="academic-question"
                    maxLength={1000}
                    onChange={(event) => setQuestion(event.target.value)}
                    placeholder="For example: What topics are covered on the midterm?"
                    required
                    value={question}
                  />
                </label>
                <button
                  className="min-h-11 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={!canAsk || isAsking || !question.trim()}
                  type="submit"
                >
                  {isAsking ? "Searching your materials…" : "Ask question"}
                </button>
              </form>
              {!status.enabled && (
                <p className="mt-3 text-sm text-slate-600">
                  The assistant is unavailable until provider safeguards are
                  configured.
                </p>
              )}
              {status.enabled && status.consent_status !== "granted" && (
                <p className="mt-3 text-sm text-slate-600">
                  Grant assistant consent above to ask a question.
                </p>
              )}
            </section>

            {answer && (
              <section
                aria-labelledby="assistant-answer-heading"
                aria-live="polite"
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
              >
                <h2
                  className="text-lg font-semibold text-slate-900"
                  id="assistant-answer-heading"
                >
                  {answer.status === "conflicting_evidence"
                    ? "Conflicting information found"
                    : answer.status === "insufficient_evidence"
                      ? "Not enough evidence"
                      : "Answer"}
                </h2>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-800">
                  {answer.answer}
                </p>
                {answer.citations.length > 0 && (
                  <div className="mt-5">
                    <h3 className="font-semibold text-slate-900">
                      Sources from your uploaded materials
                    </h3>
                    <ul className="mt-2 space-y-3">
                      {answer.citations.map((citation, index) => (
                        <li
                          className="rounded-lg bg-slate-50 p-4"
                          key={`${citation.document_id}-${citation.locator_type}-${citation.locator_value}-${index}`}
                        >
                          <p className="font-medium text-slate-900">
                            {citation.filename} ·{" "}
                            {citation.locator_type === "page"
                              ? "Page"
                              : citation.locator_type === "slide"
                                ? "Slide"
                                : "Section"}{" "}
                            {citation.locator_value}
                          </p>
                          <blockquote className="mt-2 border-l-2 border-indigo-300 pl-3 text-sm text-slate-700">
                            {citation.excerpt}
                          </blockquote>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}
          </>
        ) : null}

        <p className="text-sm text-slate-600">
          Need to manage source files?{" "}
          <Link
            className="font-semibold text-indigo-700 underline hover:text-indigo-900"
            to="/documents"
          >
            Open your academic materials
          </Link>
        </p>
      </div>
    </main>
  );
}
