import axios, { AxiosError, type AxiosRequestConfig } from "axios";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080/api/v1").replace(/\/$/, "");

const api = axios.create({
  baseURL: API_BASE,
  timeout: 20_000,
});

type ApiErrorBody = {
  message?: string | string[];
  errors?: Array<{ row?: number; message?: string }>;
};

function getErrorMessage(error: unknown): string {
  if (!axios.isAxiosError<ApiErrorBody>(error)) {
    return error instanceof Error ? error.message : "The request failed.";
  }

  const body = error.response?.data;
  const rowErrors = body?.errors?.map((item) =>
    item.row ? `Row ${item.row}: ${item.message}` : item.message,
  ).filter(Boolean);
  if (rowErrors?.length) return rowErrors.join("\n");
  if (Array.isArray(body?.message)) return body.message.join("\n");
  if (body?.message) return body.message;

  if (error.code === AxiosError.ERR_NETWORK) {
    return `Cannot reach the API at ${API_BASE}. Make sure the backend is running and CORS allows this frontend.`;
  }
  return error.message || "The request failed.";
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const config: AxiosRequestConfig = {
    url: path,
    method: options.method || "GET",
    data: options.body,
    headers: Object.fromEntries(headers.entries()),
    signal: options.signal ?? undefined,
  };

  try {
    const response = await api.request<T>(config);
    return response.data;
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
}
