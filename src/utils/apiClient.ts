/**
 * Cliente de API Directa en la Nube para Votality Web (Cero Caché Offline)
 * Toda lectura y escritura en el panel web del Administrador va directamente contra la API.
 */

const inFlightRequests = new Map<string, Promise<any>>();

export interface RequestOptions extends RequestInit {
  timeoutMs?: number;
  dedupe?: boolean;
  columns?: string[];
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasMore: boolean;
}

export function getCdnUrl(path: string): string {
  const cdnBase = import.meta.env.VITE_CDN_URL || '';
  if (!cdnBase) return path;
  const cleanBase = cdnBase.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
}

export async function dedupedFetch<T = any>(
  url: string,
  options: RequestOptions = {}
): Promise<T> {
  const { timeoutMs = 8000, dedupe = true, columns, ...fetchOptions } = options;

  let finalUrl = url;
  if (columns && columns.length > 0) {
    const separator = finalUrl.includes('?') ? '&' : '?';
    finalUrl = `${finalUrl}${separator}fields=${encodeURIComponent(columns.join(','))}`;
  }

  const method = (fetchOptions.method || 'GET').toUpperCase();
  const cacheKey = `${method}:${finalUrl}`;

  if (dedupe && method === 'GET' && inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey)! as Promise<T>;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const requestPromise = (async () => {
    try {
      const response = await fetch(finalUrl, {
        ...fetchOptions,
        cache: 'no-store',
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`HTTP Error ${response.status}: ${response.statusText}`);
      }

      return (await response.json()) as T;
    } catch (err: any) {
      if (err.name === 'AbortError') {
        throw new Error(`Timeout de petición excedido (${timeoutMs}ms) en: ${finalUrl}`);
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      inFlightRequests.delete(cacheKey);
    }
  })();

  if (dedupe && method === 'GET') {
    inFlightRequests.set(cacheKey, requestPromise);
  }

  return requestPromise;
}

export async function fetchParallel<T extends Record<string, () => Promise<any>>>(
  tasks: T
): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> | null }> {
  const keys = Object.keys(tasks) as (keyof T)[];
  const promises = keys.map((key) => tasks[key]());
  const results = await Promise.allSettled(promises);

  const output: any = {};
  results.forEach((res, idx) => {
    const key = keys[idx];
    if (res.status === 'fulfilled') {
      output[key] = res.value;
    } else {
      console.warn(`[fetchParallel] Error en tarea paralela "${String(key)}":`, res.reason);
      output[key] = null;
    }
  });

  return output;
}

export function paginateArray<T>(
  items: T[],
  page: number = 1,
  pageSize: number = 20
): PaginatedResponse<T> {
  const total = items.length;
  const safePage = Math.max(1, page);
  const totalPages = Math.ceil(total / pageSize) || 1;
  const startIndex = (safePage - 1) * pageSize;
  const data = items.slice(startIndex, startIndex + pageSize);

  return {
    data,
    total,
    page: safePage,
    pageSize,
    totalPages,
    hasMore: safePage < totalPages,
  };
}

export function projectColumns<T extends Record<string, any>, K extends keyof T>(
  items: T[],
  keys: K[]
): Pick<T, K>[] {
  return items.map((item) => {
    const projected: any = {};
    for (const key of keys) {
      if (key in item) {
        projected[key] = item[key];
      }
    }
    return projected;
  });
}
