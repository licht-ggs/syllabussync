// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { CalendarPage } from "./CalendarPage";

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

describe("CalendarPage", () => {
  it("groups an active task on its deadline date", async () => {
    const task = {
      id: "11111111-1111-4111-8111-111111111111",
      user_id: "22222222-2222-4222-8222-222222222222",
      subject_id: "33333333-3333-4333-8333-333333333333",
      title: "Final project",
      description: null,
      task_type: "Project",
      custom_type: null,
      due_date: "2026-12-16",
      due_time: null,
      due_timezone: null,
      due_at: null,
      priority: "High",
      status: "In Progress",
      estimated_duration_minutes: 120,
      reference_url: null,
      version: 1,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    const getSession = vi.fn().mockResolvedValue({
      data: { session: { access_token: "test-token" } },
      error: null,
    });
    const auth: AuthContextValue = {
      client: {
        auth: { getSession },
      } as never,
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
      vi.fn().mockResolvedValue(
        response({
          tasks: [task],
          next_cursor: null,
          preferred_timezone: "Asia/Manila",
        }),
      ),
    );

    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter>
          <CalendarPage now={new Date(2026, 11, 6)} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText("December 2026")).toBeTruthy();
    expect(
      await screen.findByRole("link", { name: "Final project" }),
    ).toBeTruthy();
  });
});
