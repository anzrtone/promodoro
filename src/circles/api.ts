/** Thin client for the study-circle routes in worker/circles.js. Blobs are base64 ciphertext. */
import { API_BASE } from '@/config/api';

export class CircleError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

export interface CircleDump {
  meta: string | null;
  members: Array<{ id: string; blob: string; at: number }>;
}

async function call(path: string, init: RequestInit, fetchImpl: typeof fetch, base: string | null): Promise<Response> {
  if (!base) throw new CircleError('Study circles need the Promodoro server, and this build has none. Week cards still work.');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    return await fetchImpl(`${base}${path}`, { ...init, signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch {
    throw new CircleError("Couldn't reach the server. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }
}

function fail(res: Response): never {
  if (res.status === 409) throw new CircleError('That circle is full (12 people).', 409);
  if (res.status === 429) throw new CircleError('Too many requests at once. Wait a minute and try again.', 429);
  if (res.status === 403) throw new CircleError("The server didn't accept this device's key for that circle.", 403);
  throw new CircleError(`The server said ${res.status}.`, res.status);
}

/** The circle's blobs, or null when no circle has that code (never created, or gone after 14 quiet days). */
export async function circleGet(id: string, token: string, fetchImpl: typeof fetch = fetch, base = API_BASE): Promise<CircleDump | null> {
  const res = await call(`/circle/${id}`, { method: 'GET', headers: { 'x-circle-token': token } }, fetchImpl, base);
  if (res.status === 404) return null;
  if (!res.ok) fail(res);
  return (await res.json()) as CircleDump;
}

export async function circlePutEntry(id: string, token: string, memberId: string, memberToken: string, blob: string, fetchImpl: typeof fetch = fetch, base = API_BASE): Promise<void> {
  const res = await call(
    `/circle/${id}/m/${memberId}`,
    { method: 'PUT', headers: { 'content-type': 'application/json', 'x-circle-token': token, 'x-member-token': memberToken }, body: JSON.stringify({ blob }) },
    fetchImpl,
    base,
  );
  if (!res.ok) fail(res);
}

export async function circlePutMeta(id: string, token: string, blob: string, fetchImpl: typeof fetch = fetch, base = API_BASE): Promise<void> {
  const res = await call(`/circle/${id}/meta`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-circle-token': token }, body: JSON.stringify({ blob }) }, fetchImpl, base);
  if (!res.ok) fail(res);
}

export async function circleLeave(id: string, token: string, memberId: string, memberToken: string, fetchImpl: typeof fetch = fetch, base = API_BASE): Promise<void> {
  const res = await call(`/circle/${id}/m/${memberId}`, { method: 'DELETE', headers: { 'x-circle-token': token, 'x-member-token': memberToken } }, fetchImpl, base);
  // 404: the circle is already gone, which is what leaving wants anyway.
  if (!res.ok && res.status !== 404) fail(res);
}
