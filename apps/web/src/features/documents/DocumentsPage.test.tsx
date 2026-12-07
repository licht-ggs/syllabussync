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
import { DocumentsPage } from "./DocumentsPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const documentRow = {
  id: "11111111-1111-4111-8111-111111111111",
  owner_id: "22222222-2222-4222-8222-222222222222",
  subject_id: null,
  filename: "Syllabus.pdf",
  content_type: "application/pdf",
  file_size: 1024,
  sha256: "a".repeat(64),
  page_count: 3,
  unit_type: "page",
  unit_count: 3,
  processing_status: "uploaded",
  created_at: "2026-11-20T00:00:00.000Z",
  updated_at: "2026-11-20T00:00:00.000Z",
  processing_progress_percent: null,
  processing_error_code: null,
};

const presentationRow = {
  ...documentRow,
  filename: "Lecture slides.pptx",
  content_type:
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  page_count: 7,
  unit_type: "slide",
  unit_count: 7,
};

function response(payload: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderDocuments(fetchMock: typeof fetch) {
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
        <DocumentsPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("DocumentsPage", () => {
  it("shows the private academic-material library and processing boundary", async () => {
    renderDocuments(
      vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/documents/ai-processing/status")
          return response({
            enabled: false,
            provider_category: "openai",
            model: "gpt-4.1-mini",
            disclosure_version: "syllabussync-ai-v1",
            consent_status: null,
            consented_at: null,
          });
        if (url === "/api/documents") return response([documentRow]);
        return response({
          academic_years: [],
          academic_periods: [],
          subjects: [],
          current_academic_period_id: null,
        });
      }),
    );

    expect(await screen.findByText("Syllabus.pdf")).toBeTruthy();
    expect(
      screen.getByText("Uploaded · text extraction not started"),
    ).toBeTruthy();
    expect(
      screen.getByText(/External AI processing is currently disabled/),
    ).toBeTruthy();
    expect(screen.getByText(/No active subjects are available/)).toBeTruthy();
  });

  it("uploads a PDF through the authenticated API and refreshes the list", async () => {
    let uploadRequest: RequestInit | undefined;
    let listed = false;
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          if (String(input) === "/api/documents" && init?.method === "POST") {
            uploadRequest = init;
            return response(documentRow, 201);
          }
          if (String(input) === "/api/documents") {
            return response(listed ? [documentRow] : []);
          }
          if (String(input) === "/api/academic/workspace") {
            listed = true;
            return response({
              academic_years: [],
              academic_periods: [],
              subjects: [],
              current_academic_period_id: null,
            });
          }
          if (String(input) === "/api/documents/ai-processing/status") {
            return response({
              enabled: false,
              provider_category: "openai",
              model: "gpt-4.1-mini",
              disclosure_version: "syllabussync-ai-v1",
              consent_status: null,
              consented_at: null,
            });
          }
          return response({ error: "Unexpected request" }, 500);
        },
      );
    renderDocuments(fetchMock);
    await screen.findByText("You haven’t uploaded academic materials yet.");

    const file = new File(["%PDF-1.4"], "My syllabus.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(screen.getByLabelText("PDF or PPTX file"), {
      target: { files: [file] },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Upload material" }).closest("form")!,
    );

    expect(await screen.findByText("Syllabus.pdf")).toBeTruthy();
    expect(uploadRequest?.headers).toMatchObject({
      Authorization: "Bearer test-token",
      "Content-Type": "application/pdf",
      "X-Document-Filename": "My%20syllabus.pdf",
    });
    expect(uploadRequest?.body).toBe(file);
    expect(
      await screen.findByText(
        "Academic material uploaded. Start text extraction from the document list.",
      ),
    ).toBeTruthy();
  });

  it("keeps active subject choices available when AI status cannot load", async () => {
    const subject = {
      id: "33333333-3333-4333-8333-333333333333",
      user_id: "22222222-2222-4222-8222-222222222222",
      academic_period_id: "44444444-4444-4444-8444-444444444444",
      name: "Biology",
      subject_code: null,
      instructor: null,
      units: null,
      schedule_text: null,
      room: null,
      is_active: true,
      created_at: "2026-11-20T00:00:00.000Z",
      updated_at: "2026-11-20T00:00:00.000Z",
    };
    const fetchMock = vi
      .fn()
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/documents/ai-processing/status")
          return response({ error: "Unavailable" }, 503);
        if (url === "/api/documents") return response([]);
        return response({
          academic_years: [],
          academic_periods: [],
          subjects: [subject],
          current_academic_period_id: null,
        });
      });

    renderDocuments(fetchMock);

    expect(await screen.findByRole("option", { name: "Biology" })).toBeTruthy();
    expect(
      screen.getByText(/AI processing settings are currently unavailable/),
    ).toBeTruthy();
    expect(
      screen.queryByText("Your academic subjects could not be loaded."),
    ).toBeNull();
  });

  it("allows uploading without a subject when the workspace request fails", async () => {
    let uploadRequest: RequestInit | undefined;
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url === "/api/documents" && init?.method === "POST") {
            uploadRequest = init;
            return response(documentRow, 201);
          }
          if (url === "/api/documents") return response([]);
          if (url === "/api/academic/workspace")
            return response({ error: "Unavailable" }, 503);
          return response({
            enabled: false,
            provider_category: "openai",
            model: "gpt-4.1-mini",
            disclosure_version: "syllabussync-ai-v1",
            consent_status: null,
            consented_at: null,
          });
        },
      );

    renderDocuments(fetchMock);
    expect(
      await screen.findByText(/Your subjects could not be loaded/),
    ).toBeTruthy();

    const file = new File(["%PDF-1.4"], "My syllabus.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(screen.getByLabelText("PDF or PPTX file"), {
      target: { files: [file] },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Upload material" }).closest("form")!,
    );

    expect(
      await screen.findByText(
        "Academic material uploaded. Start text extraction from the document list.",
      ),
    ).toBeTruthy();
    expect(uploadRequest?.headers).not.toHaveProperty("X-Subject-Id");
  });

  it("shows PPTX slide counts and offers the source presentation for download", async () => {
    renderDocuments(
      vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/documents/ai-processing/status")
          return response({
            enabled: false,
            provider_category: "openai",
            model: "gpt-4.1-mini",
            disclosure_version: "syllabussync-ai-v1",
            consent_status: null,
            consented_at: null,
          });
        if (url === "/api/documents") return response([presentationRow]);
        return response({
          academic_years: [],
          academic_periods: [],
          subjects: [],
          current_academic_period_id: null,
        });
      }),
    );

    expect(await screen.findByText("Lecture slides.pptx")).toBeTruthy();
    expect(screen.getByText(/7 slides/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download PPTX" })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Review requirements" }),
    ).toBeNull();
  });

  it("does not call the delete endpoint when the student cancels deletion", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/documents/ai-processing/status")
          return response({
            enabled: false,
            provider_category: "openai",
            model: "gpt-4.1-mini",
            disclosure_version: "syllabussync-ai-v1",
            consent_status: null,
            consented_at: null,
          });
        if (url === "/api/documents") return response([documentRow]);
        return response({
          academic_years: [],
          academic_periods: [],
          subjects: [],
          current_academic_period_id: null,
        });
      });
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderDocuments(fetchMock);
    await screen.findByText("Syllabus.pdf");

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE"),
    ).toBe(false);
  });

  it("uploads directly to Supabase Storage when a Supabase browser client is available", async () => {
    const uploadMock = vi.fn().mockResolvedValue({ error: null });
    const storageClient = {
      storage: {
        from: vi.fn().mockReturnValue({
          upload: uploadMock,
        }),
      },
    } as unknown as AuthContextValue["client"];
    const fetchMock = vi
      .fn()
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/documents/prepare-upload") {
          return response(
            {
              document: { ...documentRow, processing_status: "uploading" },
              storage_bucket: "academic-documents",
              storage_path: `${documentRow.owner_id}/${documentRow.id}.pdf`,
            },
            201,
          );
        }
        if (url === `/api/documents/${documentRow.id}/complete-upload`) {
          return response({ ...documentRow, processing_status: "queued" });
        }
        if (url === "/api/documents") return response([]);
        if (url === "/api/documents/ai-processing/status") {
          return response({
            enabled: false,
            provider_category: "openai",
            model: "gpt-4.1-mini",
            disclosure_version: "syllabussync-ai-v1",
            consent_status: null,
            consented_at: null,
          });
        }
        return response({
          academic_years: [],
          academic_periods: [],
          subjects: [],
          current_academic_period_id: null,
        });
      });
    const auth: AuthContextValue = {
      client: storageClient,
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
    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter>
          <DocumentsPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await screen.findByText("You haven’t uploaded academic materials yet.");

    const fileInput = screen.getByLabelText("PDF or PPTX file");
    const pdfFile = new File(["%PDF-1.4"], "Direct.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(pdfFile, "arrayBuffer", {
      value: async () => new TextEncoder().encode("%PDF-1.4").buffer,
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });
    fireEvent.submit(
      screen.getByRole("button", { name: "Upload material" }).closest("form")!,
    );

    await waitFor(() => expect(uploadMock).toHaveBeenCalledOnce());
    expect(uploadMock).toHaveBeenCalledWith(
      `${documentRow.owner_id}/${documentRow.id}.pdf`,
      pdfFile,
      { contentType: "application/pdf", upsert: false },
    );
    expect(
      await screen.findByText(
        "Academic material uploaded. Text extraction is queued.",
      ),
    ).toBeTruthy();
  });
});
