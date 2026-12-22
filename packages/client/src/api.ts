export class ApiError extends Error {
  readonly status: number
  /** A machine-readable reason the server sent with some errors (e.g. `WORKOUT_FINISHED`). */
  readonly code: string | undefined

  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

/** Shown when a call never got an answer (no signal, or it took too long). */
export const NO_CONNECTION_MESSAGE = 'No connection. Try again in a moment.'

/**
 * How long a call may take before we give up, so a spinner never spins forever on bad signal.
 * Claude calls (builders, food estimates) wait as long as the server lets Claude take, plus a bit.
 */
const DEFAULT_TIMEOUT_MS = 20_000
const LONG_CALLS: Array<[RegExp, number]> = [
  [/^\/program-builder$/, 180_000],
  [/^\/workout-builder$/, 100_000],
  [/^\/exercise-builder$/, 70_000],
  [/^\/me\/food\/(describe|photo)$/, 45_000],
]
const UPLOAD_TIMEOUT_MS = 60_000

function timeoutFor(path: string, method: string): number {
  if (method === 'GET') return DEFAULT_TIMEOUT_MS
  return LONG_CALLS.find(([pattern]) => pattern.test(path))?.[1] ?? DEFAULT_TIMEOUT_MS
}

/** fetch with a time limit; a timeout or a dropped connection becomes one friendly error. */
async function send(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  } catch (err) {
    // TypeError: offline or the connection dropped. TimeoutError: no answer in time.
    if (err instanceof TypeError || (err instanceof DOMException && err.name === 'TimeoutError'))
      throw new Error(NO_CONNECTION_MESSAGE)
    throw err
  }
}

async function readError(res: Response, data: unknown): Promise<ApiError> {
  const body = data as { error?: string; code?: string } | null
  return new ApiError(res.status, body?.error ?? res.statusText, body?.code)
}

/** Calls the API on the same origin. The session cookie rides along. */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const method = init.method ?? 'GET'
  const res = await send(
    `/api${path}`,
    {
      method,
      credentials: 'same-origin',
      headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    },
    timeoutFor(path.split('?')[0] ?? path, method),
  )
  const data: unknown = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw await readError(res, data)
  return data as T
}

/** Sends a form with files (photos) to the API on the same origin. */
export async function apiForm<T>(path: string, form: FormData): Promise<T> {
  const res = await send(
    `/api${path}`,
    { method: 'POST', credentials: 'same-origin', body: form },
    Math.max(UPLOAD_TIMEOUT_MS, timeoutFor(path, 'POST')),
  )
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) throw await readError(res, data)
  return data as T
}
