import { describe, expect, it } from "vitest";
import { apiUrl, resolveApiBaseUrl } from "./api";

describe("apiUrl", () => {
  it("returns a relative path when VITE_API_BASE_URL is unset", () => {
    expect(resolveApiBaseUrl("")).toBe("");
    expect(apiUrl("/api/tasks", "")).toBe("/api/tasks");
    expect(apiUrl("api/health", "")).toBe("/api/health");
  });

  it("prepends the configured API base URL without double slashes", () => {
    expect(apiUrl("/api/academic-assistant/status", "https://api.example.com/")).toBe(
      "https://api.example.com/api/academic-assistant/status",
    );
  });

  it("rejects non-http API base URLs", () => {
    expect(() => apiUrl("/api/health", "ftp://api.example.com")).toThrow(
      "Invalid API configuration",
    );
  });
});
