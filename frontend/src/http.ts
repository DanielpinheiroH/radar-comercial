export const NETWORK_ERROR = 'Não foi possível conectar ao servidor. Tente novamente.';
export const LOGIN_ERROR = 'E-mail ou senha incorretos.';
export const INTERNAL_ERROR = 'Ocorreu um erro inesperado. Tente novamente.';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function apiUrl(base: string, path: string) {
  const normalizedBase = base.replace(/\/+$/, '');
  // The configured base already includes /api. Accept either endpoint notation once.
  const endpoint = path.replace(/^\/api(?=\/|$)/, '');
  return `${normalizedBase}/${endpoint.replace(/^\/+/, '')}`;
}

export function createHttpClient(base: string, unauthorized: () => void, fetcher: typeof fetch = fetch) {
  return async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers);
    const method = (options.method ?? 'GET').toUpperCase();
    if (options.body) headers.set('Content-Type', 'application/json');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers.set('X-Radar-CSRF', '1');
    let response: Response;
    try {
      response = await fetcher(apiUrl(base, path), {
        ...options, method, headers, credentials: 'include', cache: 'no-store',
        signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
      });
    } catch {
      throw new ApiError(0, NETWORK_ERROR);
    }
    const login = path.replace(/^\/api(?=\/)/, '') === '/auth/login';
    if (response.status === 401) {
      if (!login) unauthorized();
      throw new ApiError(401, login ? LOGIN_ERROR : 'Sua sessão expirou. Entre novamente.');
    }
    if ([502, 503, 504].includes(response.status)) throw new ApiError(response.status, NETWORK_ERROR);
    if (response.status >= 500) throw new ApiError(response.status, INTERNAL_ERROR);
    let body: unknown;
    try { body = await response.json(); } catch { throw new ApiError(response.status, INTERNAL_ERROR); }
    if (!response.ok) {
      const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' ? body.error : INTERNAL_ERROR;
      throw new ApiError(response.status, message);
    }
    return body as T;
  };
}
