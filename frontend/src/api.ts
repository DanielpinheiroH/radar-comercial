import { createHttpClient, ApiError, INTERNAL_ERROR } from './http';
export { ApiError } from './http';
// Development always uses the same origin through Vite; production may use an
// explicit API URL or /api behind the deployment's reverse proxy.
const baseUrl = import.meta.env.DEV ? '/api' : (import.meta.env.VITE_API_URL?.trim() || '/api');
export const api = createHttpClient(baseUrl, () => window.dispatchEvent(new Event('radar:unauthorized')));
export async function checkHealth(path: '/health' | '/health/database', signal: AbortSignal): Promise<void> {
  const body: unknown = await api(path, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) });
  if (!body || typeof body !== 'object' || !('status' in body) || body.status !== 'ok') throw new ApiError(500, INTERNAL_ERROR);
}
