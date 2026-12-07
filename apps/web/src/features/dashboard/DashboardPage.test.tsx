// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { DashboardPage } from "./DashboardPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function response(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("DashboardPage", () => {
  it("reports workspace failures as workspace errors, not profile errors", async () => {
    const getSession = vi.fn().mockResolvedValue({
      data: { session: { access_token: "test-token" } },
      error: null,
    });
    const auth: AuthContextValue = {
      client: { auth: { getSession } } as never,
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
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/profile")
          return response({
            id: "22222222-2222-4222-8222-222222222222",
            display_name: "Student",
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-01T00:00:00Z",
          });
        if (url.startsWith("/api/tasks"))
          return response({
            tasks: [],
            next_cursor: null,
            preferred_timezone: "Asia/Manila",
          });
        if (url === "/api/academic/workspace")
          return response({ error: "Unavailable" }, 503);
        return response({ error: "Unexpected request" }, 500);
      }),
    );

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter>
          <DashboardPage now={new Date("2026-12-06T00:30:00Z")} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      await screen.findAllByText(
        "Your academic workspace could not be loaded. Please try again.",
      ),
    ).toHaveLength(2);
    expect(
      screen.queryByText("Your profile could not be loaded. Please try again."),
    ).toBeNull();
  });

  it("keeps the dashboard available when profile details are missing", async () => {
    const getSession = vi.fn().mockResolvedValue({
      data: { session: { access_token: "test-token" } },
      error: null,
    });
    const auth: AuthContextValue = {
      client: { auth: { getSession } } as never,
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
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/profile")
          return response({ error: "Profile not found" }, 404);
        if (url.startsWith("/api/tasks"))
          return response({
            tasks: [],
            next_cursor: null,
            preferred_timezone: "Asia/Manila",
          });
        if (url === "/api/academic/workspace")
          return response({
            academic_years: [],
            academic_periods: [],
            subjects: [],
            current_academic_period_id: null,
          });
        return response({ error: "Unexpected request" }, 500);
      }),
    );

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter>
          <DashboardPage now={new Date("2026-12-06T00:30:00Z")} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText("Workload overview")).toBeTruthy();
    expect(
      screen.getByText(
        "Your profile details are unavailable. You can still use the dashboard.",
      ),
    ).toBeTruthy();
  });

  it("summarizes active, overdue, due-today, and next-seven-day work", async () => {
    const getSession = vi.fn().mockResolvedValue({
      data: { session: { access_token: "test-token" } },
      error: null,
    });
    const auth: AuthContextValue = {
      client: { auth: { getSession } } as never,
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
    const workspace = {
      academic_years: [],
      academic_periods: [],
      subjects: [
        {
          id: "33333333-3333-4333-8333-333333333333",
          user_id: "22222222-2222-4222-8222-222222222222",
          academic_period_id: "44444444-4444-4444-8444-444444444444",
          name: "Biology",
          subject_code: "BIO-101",
          instructor: null,
          units: null,
          schedule_text: null,
          room: null,
          is_active: true,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
      ],
      current_academic_period_id: null,
    };
    const tasks = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        user_id: "22222222-2222-4222-8222-222222222222",
        subject_id: "33333333-3333-4333-8333-333333333333",
        title: "Lab report",
        description: null,
        task_type: "Laboratory",
        custom_type: null,
        due_date: "2026-12-06",
        due_time: null,
        due_timezone: null,
        due_at: null,
        priority: "High",
        status: "In Progress",
        estimated_duration_minutes: 90,
        reference_url: null,
        version: 1,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "55555555-5555-4555-8555-555555555555",
        user_id: "22222222-2222-4222-8222-222222222222",
        subject_id: "33333333-3333-4333-8333-333333333333",
        title: "Late quiz",
        description: null,
        task_type: "Quiz",
        custom_type: null,
        due_date: "2026-12-01",
        due_time: null,
        due_timezone: null,
        due_at: null,
        priority: "Urgent",
        status: "Not Started",
        estimated_duration_minutes: null,
        reference_url: null,
        version: 1,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/profile")
          return response({
            id: "22222222-2222-4222-8222-222222222222",
            display_name: "Student",
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-01T00:00:00Z",
          });
        if (url.startsWith("/api/tasks"))
          return response({
            tasks,
            next_cursor: null,
            preferred_timezone: "Asia/Manila",
          });
        if (url === "/api/academic/workspace") return response(workspace);
        return response({ error: "Unexpected request" }, 500);
      }),
    );

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter>
          <DashboardPage now={new Date("2026-12-06T00:30:00Z")} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText("Workload overview")).toBeTruthy();
    expect(screen.getByText("Lab report")).toBeTruthy();
    expect(screen.getAllByText("1h 30m").length).toBeGreaterThan(0);
  });
});
