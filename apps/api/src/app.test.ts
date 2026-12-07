import request from "supertest";
import { describe, expect, it } from "vitest";
import { app, createApp } from "./app.js";

describe("API", () => {
  it("reports API process health without claiming database health", async () => {
    const response = await request(app).get("/api/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok", service: "api" });
  });

  it("returns a JSON 404 for an unknown route", async () => {
    const response = await request(app).get("/api/unknown");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: "Not found" });
  });

  it("requires authentication for profile access", async () => {
    const response = await request(app).get("/api/profile");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "Authentication required" });
  });

  it("requires authentication for academic workspace access", async () => {
    const response = await request(app).get("/api/academic/workspace");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "Authentication required" });
  });

  it("handles malformed JSON with a client error response", async () => {
    const response = await request(app)
      .post("/api/unknown")
      .set("Content-Type", "application/json")
      .send("{");

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "Request failed" });
  });

  it("allows configured CORS origins and exposes Retry-After", async () => {
    const corsApp = createApp({
      allowedOrigins: ["https://syllabussync.vercel.app"],
    });

    const preflight = await request(corsApp)
      .options("/api/academic-assistant/query")
      .set("Origin", "https://syllabussync.vercel.app");

    expect(preflight.status).toBe(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe(
      "https://syllabussync.vercel.app",
    );
    expect(preflight.headers["access-control-expose-headers"]).toBe(
      "Retry-After",
    );

    const disallowed = await request(corsApp)
      .get("/api/health")
      .set("Origin", "https://untrusted.example.com");

    expect(disallowed.status).toBe(200);
    expect(disallowed.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
