// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { AcademicAssistantPage } from "./AcademicAssistantPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const grantedConsent = {
  id: "33333333-3333-4333-8333-333333333333",
  owner_id: "22222222-2222-4222-8222-222222222222",
  purpose: "workspace_academic_question_answering",
  provider_category: "openai",
  disclosure_version: "syllabussync-assistant-v2",
  consent_status: "granted",
  created_at: "2026-12-01T00:00:00.000Z",
  revoked_at: null,
};

function response(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderAssistant(fetchMock: typeof fetch) {
  const auth: AuthContextValue = {
    client: null,
    configurationError: null,
    initializationError: null,
    isLoading: false,
    recoveryPending: false,
    session: {
      access_token: "test-token",
      user: { email: "student@example.edu" },
    } as Session,
    setRecoveryPending: () => undefined,
  };
  vi.stubGlobal("fetch", fetchMock);
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <AcademicAssistantPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("AcademicAssistantPage", () => {
  it("requires separate consent and presents answers with source locations", async () => {
    let consentGranted = false;
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url === "/api/academic-assistant/status")
            return response({
              enabled: true,
              provider_category: "openai",
              model: "gpt-4.1-mini",
              data_retention_mode: "standard",
              disclosure_version: "syllabussync-assistant-v2",
              consent_status: consentGranted ? "granted" : null,
              consented_at: consentGranted ? grantedConsent.created_at : null,
            });
          if (url === "/api/academic-assistant/consent") {
            consentGranted = true;
            expect(JSON.parse(String(init?.body))).toEqual({
              consent_status: "granted",
            });
            return response(grantedConsent);
          }
          if (url === "/api/academic-assistant/query")
            return response({
              status: "answered",
              answer: "The midterm covers units 1–3.",
              citations: [
                {
                  document_id: "11111111-1111-4111-8111-111111111111",
                  filename: "Biology.pptx",
                  content_type:
                    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                  locator_type: "slide",
                  locator_value: "4",
                  excerpt: "Midterm examination: Units 1–3.",
                },
              ],
            });
          return response({ error: "Unexpected request" }, 500);
        },
      );
    renderAssistant(fetchMock);

    fireEvent.click(
      await screen.findByRole("button", {
        name: "I consent to workspace assistant processing",
      }),
    );
    expect(
      await screen.findByText(
        /Deployment-declared provider retention mode: Standard OpenAI API data controls/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(/retained in abuse-monitoring logs for up to 30 days/),
    ).toBeTruthy();
    expect(
      screen.getByText(/cannot recall information already sent/),
    ).toBeTruthy();
    fireEvent.change(await screen.findByRole("textbox", { name: "Question" }), {
      target: { value: "What does the midterm cover?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask question" }));

    expect(
      await screen.findByText("The midterm covers units 1–3."),
    ).toBeTruthy();
    expect(screen.getByText("Biology.pptx · Slide 4")).toBeTruthy();
    expect(screen.getByText("Midterm examination: Units 1–3.")).toBeTruthy();
    const queryCall = fetchMock.mock.calls.find(
      ([input]) => String(input) === "/api/academic-assistant/query",
    );
    expect(queryCall?.[1]?.headers).toMatchObject({
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(queryCall?.[1]?.body))).toEqual({
      question: "What does the midterm cover?",
    });
  });

  it("keeps questions disabled when provider processing is unavailable", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      response({
        enabled: false,
        provider_category: "openai",
        model: "gpt-4.1-mini",
        data_retention_mode: null,
        disclosure_version: "syllabussync-assistant-v2",
        consent_status: null,
        consented_at: null,
      }),
    );
    renderAssistant(fetchMock);

    expect(
      await screen.findByRole("button", { name: "Ask question" }),
    ).toHaveProperty("disabled", true);
    expect(
      screen.getByText(/External assistant processing is disabled/),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /If enabled with standard OpenAI API data controls, content may be retained/,
      ),
    ).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(
        ([input]) => String(input) === "/api/academic-assistant/query",
      ),
    ).toBe(false);
  });

  it.each([
    { mode: "zdr" as const, label: "Zero Data Retention" },
    {
      mode: "modified_abuse_monitoring" as const,
      label: "Modified Abuse Monitoring",
    },
  ])(
    "discloses declared $label controls without claiming standard retention",
    async ({ mode, label }) => {
      const fetchMock = vi.fn().mockResolvedValue(
        response({
          enabled: true,
          provider_category: "openai",
          model: "gpt-4.1-mini",
          data_retention_mode: mode,
          disclosure_version: "syllabussync-assistant-v2",
          consent_status: null,
          consented_at: null,
        }),
      );
      renderAssistant(fetchMock);

      expect(
        await screen.findByText(
          new RegExp(`This deployment declares ${label}`),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(/cannot verify provider-side eligibility/),
      ).toBeTruthy();
      expect(screen.queryByText(/up to 30 days/)).toBeNull();
    },
  );

  it("allows students to revoke existing consent while processing is disabled", async () => {
    let consentStatus: "granted" | null = "granted";
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url === "/api/academic-assistant/status")
            return response({
              enabled: false,
              provider_category: "openai",
              model: "gpt-4.1-mini",
              data_retention_mode: null,
              disclosure_version: "syllabussync-assistant-v2",
              consent_status: consentStatus,
              consented_at: consentStatus ? grantedConsent.created_at : null,
            });
          if (url === "/api/academic-assistant/consent") {
            expect(JSON.parse(String(init?.body))).toEqual({
              consent_status: "revoked",
            });
            consentStatus = null;
            return response({ ...grantedConsent, consent_status: "revoked" });
          }
          return response({ error: "Unexpected request" }, 500);
        },
      );
    renderAssistant(fetchMock);

    expect(
      await screen.findByText(/External assistant processing is disabled/),
    ).toBeTruthy();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Revoke assistant processing consent",
      }),
    );

    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: "Revoke assistant processing consent",
        }),
      ).toBeNull(),
    );
  });
});
