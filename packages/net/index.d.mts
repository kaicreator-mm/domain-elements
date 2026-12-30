export type Method = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export interface HttpHost {
  origin: string
  methods?: readonly Method[]
  headers?: HeadersInit
  fetch?: typeof fetch
  maxBytes?: number
  maxRequestBytes?: number
  timeoutMs?: number
  idempotencyPrefix?: string
}
export interface HttpInput { method?: Method; path: string; body?: string | Uint8Array }
export interface HttpResult { status: number; ok: boolean; headers: Record<string,string> }
export function stream(host: HttpHost, input: HttpInput, signal?: AbortSignal):
  Promise<HttpResult & {body: AsyncIterable<Uint8Array>; cancel(): Promise<void>}>
export function request(host: HttpHost, input: HttpInput, signal?: AbortSignal):
  Promise<HttpResult & {body: Buffer}>
