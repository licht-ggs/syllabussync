import { z } from "zod";

const apiBaseUrlSchema = z
  .string()
  .trim()
  .refine(
    (value) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "VITE_API_BASE_URL must be an http or https URL" },
  );

export function resolveApiBaseUrl(rawBaseUrl?: string): string {
  const parsed = apiBaseUrlSchema.safeParse(rawBaseUrl ?? "");
  if (!parsed.success) {
    throw new Error(`Invalid API configuration: ${parsed.error.message}`);
  }
  return parsed.data.replace(/\/+$/, "");
}

export function apiUrl(path: string, rawBaseUrl?: string): string {
  const baseUrl = resolveApiBaseUrl(
    rawBaseUrl ?? (import.meta.env.VITE_API_BASE_URL as string | undefined),
  );
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}
