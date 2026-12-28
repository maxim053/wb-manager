import { Logger } from '@nestjs/common';

export type WbErrorCode =
  | 'WB_NOT_FOUND'
  | 'WB_UNAVAILABLE'
  | 'WB_RATE_LIMIT'
  | 'WB_AUTH'
  | 'WB_REQUEST'
  | 'WB_INVALID_RESPONSE'
  | 'WB_NOT_IMPLEMENTED';
export class WbError extends Error {
  constructor(
    public readonly code: WbErrorCode,
    message: string,
    public readonly status?: number,
    public readonly retryAt?: number,
  ) {
    super(message);
    this.name = 'WbError';
  }
}
export interface WbLogger {
  log(message: string): void;
  error(message: string): void;
}
export interface TransportOptions {
  baseUrl: string;
  token: string;
  intervalMs: number;
  fullstatsCooldownMs: number;
  mediaCooldownMs: number;
  timeoutMs: number;
  fetch?: typeof fetch;
  logger?: WbLogger;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onSuccess?: (path: string, group: RequestGroup) => Promise<void>;
  beforeRequest?: (path: string, group: RequestGroup) => Promise<void>;
  onRateLimit?: (
    path: string,
    group: RequestGroup,
    until: number,
  ) => Promise<void>;
}
export type RequestGroup = 'default' | 'fullstats' | 'media';

/** One FIFO queue per adapter; retries use the same pacing/cooldown gates. */
export class WbTransport {
  private tail: Promise<unknown> = Promise.resolve();
  private nextRequest = 0;
  private nextGroup: Record<RequestGroup, number> = {
    default: 0,
    fullstats: 0,
    media: 0,
  };
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly fetcher: typeof fetch;
  private readonly logger: WbLogger;
  constructor(private readonly options: TransportOptions) {
    this.now = options.now ?? Date.now;
    this.sleep =
      options.sleep ??
      ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.fetcher = options.fetch ?? globalThis.fetch;
    this.logger = options.logger ?? new Logger('WB');
  }
  request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    group: RequestGroup = 'default',
    headers: Record<string, string> = {},
  ): Promise<T> {
    const task = this.tail.then(() =>
      this.execute<T>(method, path, body, group, headers),
    );
    this.tail = task.catch(() => undefined);
    return task;
  }
  private async execute<T>(
    method: string,
    path: string,
    body: unknown,
    group: RequestGroup,
    headers: Record<string, string>,
  ): Promise<T> {
    const url = new URL(path, this.options.baseUrl);
    if (url.origin !== new URL(this.options.baseUrl).origin)
      throw new WbError('WB_REQUEST', 'Недопустимый адрес WB');
    // Never log headers, bodies, query parameters or upstream error messages.
    const safeUrl = url.origin + url.pathname;
    let retryAt = 0;
    for (let attempt = 1; attempt <= 3; attempt++) {
      await this.options.beforeRequest?.(url.pathname, group);
      const wait =
        Math.max(this.nextRequest, this.nextGroup[group], retryAt) - this.now();
      if (wait > 0) await this.sleep(wait);
      const started = this.now();
      this.nextRequest = started + this.options.intervalMs;
      this.nextGroup[group] =
        started +
        (group === 'fullstats'
          ? this.options.fullstatsCooldownMs
          : group === 'media'
            ? this.options.mediaCooldownMs
            : 0);
      let response: Response;
      try {
        response = await this.fetcher(url, {
          method,
          headers: {
            Authorization: this.options.token,
            ...(body instanceof FormData
              ? {}
              : { 'Content-Type': 'application/json' }),
            ...headers,
          },
          body:
            body instanceof FormData
              ? body
              : body === undefined
                ? undefined
                : JSON.stringify(body),
          signal: AbortSignal.timeout(this.options.timeoutMs),
          redirect: 'error',
        });
      } catch {
        this.logger.error(
          JSON.stringify({
            method,
            url: safeUrl,
            status: 0,
            durationMs: this.now() - started,
            attempt,
            code: 'WB_UNAVAILABLE',
          }),
        );
        if (attempt === 3 || group === 'media')
          throw new WbError(
            'WB_UNAVAILABLE',
            'WB временно недоступен. Повторите позже.',
          );
        retryAt = this.now() + 1000 * 2 ** (attempt - 1);
        continue;
      }
      const record = JSON.stringify({
        method,
        url: safeUrl,
        status: response.status,
        durationMs: this.now() - started,
        attempt,
      });
      if (response.ok) {
        this.logger.log(record);
        await this.options.onSuccess?.(url.pathname, group);
        try {
          return (await response.json()) as T;
        } catch {
          this.logger.error(
            JSON.stringify({
              method,
              url: safeUrl,
              code: 'WB_INVALID_RESPONSE',
            }),
          );
          throw new WbError(
            'WB_INVALID_RESPONSE',
            'WB вернул некорректный ответ',
            response.status,
          );
        }
      }
      this.logger.error(record);
      await response.body?.cancel();
      if (response.status === 429 || response.status >= 500) {
        const header = response.headers.get('Retry-After');
        const seconds = header === null ? NaN : Number(header);
        const retryAfter =
          header === null
            ? 0
            : Number.isFinite(seconds)
              ? Math.max(0, seconds * 1000)
              : Math.max(0, Date.parse(header) - this.now()) || 0;
        retryAt = this.now() + Math.max(1000 * 2 ** (attempt - 1), retryAfter);
        if (response.status === 429) {
          const until = Math.max(retryAt, this.nextGroup[group]);
          await this.options.onRateLimit?.(url.pathname, group, until);
          if (
            group === 'media' ||
            (this.options.onRateLimit &&
              (group === 'fullstats' ||
                url.pathname === '/api/advert/v3/adverts'))
          )
            throw new WbError(
              'WB_RATE_LIMIT',
              'Лимит WB исчерпан. Повторите позже.',
              429,
              until,
            );
        }
        // A media write may have succeeded despite a timeout/5xx: never replay it.
        if (attempt < 3 && group !== 'media') continue;
      }
      const status = response.status;
      throw new WbError(
        status === 404
          ? 'WB_NOT_FOUND'
          : status === 429
            ? 'WB_RATE_LIMIT'
            : status >= 500
              ? 'WB_UNAVAILABLE'
              : status === 401 || status === 403
                ? 'WB_AUTH'
                : 'WB_REQUEST',
        status === 404
          ? 'Карточка не найдена в WB'
          : status === 429
            ? 'Лимит WB исчерпан. Повторите позже.'
            : status === 401 || status === 403
              ? 'Проверьте токен WB и его права в настройках сервера.'
              : 'Не удалось получить данные WB. Повторите позже.',
        status,
      );
    }
    throw new WbError('WB_UNAVAILABLE', 'WB временно недоступен');
  }
}
