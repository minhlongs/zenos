// Single source of truth for ZenOS Proxy base URL across frontend clients and SSE.
export const ZENOS_DEFAULT_PORT = 20129;

export const ZENOS_PROXY_URL: string =
  process.env.NEXT_PUBLIC_ZENOS_URL || `http://127.0.0.1:${ZENOS_DEFAULT_PORT}`;

export const FACTORY_EVENTS_URL: string = `${ZENOS_PROXY_URL}/v1/factory/events`;
