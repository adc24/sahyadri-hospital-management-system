import { useEffect, useState } from "react";

const apiBase = (
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? `http://${window.location.hostname}:8000/api` : "/api")
).replace(/\/$/, "");

export const apiUrl = (path: string) => `${apiBase}${path}`;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "We could not reach the hospital service. Please try again.";
}

type Options = {
  method?: "GET" | "POST" | "PUT";
  body?: unknown;
  signal?: AbortSignal;
};

async function request(path: string, options: Options) {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
      ...(options.body !== undefined
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(options.body),
          }
        : {}),
      credentials: "include",
      cache: "no-store",
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(
      0,
      "We could not reach the hospital service. Please try again.",
    );
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const field = data?.fields?.[0];
    const label = field?.field
      ?.split(".")
      .pop()
      ?.replace(/([a-z])([A-Z])/g, "$1 $2");
    const detail =
      field && label
        ? `${label[0].toUpperCase()}${label.slice(1)}: ${field.message}`
        : data?.detail;
    throw new ApiError(
      response.status,
      typeof detail === "string"
        ? detail
        : "The service could not process this request. Please try again.",
    );
  }
  return response;
}

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const response = await request(path, options);
  if (response.status === 204) return undefined as T;
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new ApiError(
      503,
      "The appointment service is starting. Please wait a moment and try again.",
    );
  }
  return response.json() as Promise<T>;
}

// The hosted API can sleep when idle and take up to a minute to wake.
const RETRYABLE = new Set([0, 502, 503, 504]);
const WAKE_DELAYS = [
  1500, 2500, 4000, 5000, 6000, 8000, 8000, 10000, 10000, 10000, 10000,
];

function pause(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });
}

/** Read-only request that keeps trying while the service wakes up. */
export async function apiRetry<T>(
  path: string,
  options: Options = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await api<T>(path, options);
    } catch (error) {
      const retry =
        error instanceof ApiError &&
        RETRYABLE.has(error.status) &&
        attempt < WAKE_DELAYS.length;
      if (!retry || options.signal?.aborted) throw error;
      await pause(WAKE_DELAYS[attempt], options.signal);
    }
  }
}

let warm: Promise<unknown> | null = null;
/** Make sure the service is awake before sending a change (registration, login, etc.). */
export function wakeService() {
  warm ??= apiRetry("/health").then(
    (result) => {
      window.setTimeout(() => (warm = null), 60000);
      return result;
    },
    (error) => {
      warm = null;
      throw error;
    },
  );
  return warm;
}

export function useApi<T>(path: string | null, body?: unknown) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const key = path ? `${path}\n${payload ?? ""}` : "";
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{
    key: string;
    data?: T;
    error?: ApiError;
  }>({ key: "" });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    apiRetry<T>(path, {
      body: payload === undefined ? undefined : JSON.parse(payload),
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setState({ key, data });
      })
      .catch((error: ApiError) => {
        if (!controller.signal.aborted) setState({ key, error });
      });
    return () => controller.abort();
  }, [path, payload, key, version]);
  return {
    data: state.key === key ? state.data : undefined,
    error: state.key === key ? state.error : undefined,
    loading: Boolean(path && state.key !== key),
    refresh: () => setVersion((n) => n + 1),
    replace: (data: T) => setState({ key, data }),
  };
}

export async function downloadFile(path: string, options: Options = {}) {
  const response = await request(path, options);
  if (
    !/^(application\/pdf|text\/csv)\b/.test(
      response.headers.get("content-type") ?? "",
    )
  ) {
    throw new ApiError(
      503,
      "A valid export was not returned by the hospital API.",
    );
  }
  const file = await response.blob();
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download =
    response.headers
      .get("Content-Disposition")
      ?.match(/filename="?([\w.-]+)/i)?.[1] ?? "sahyadri-report";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
