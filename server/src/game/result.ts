import type { ErrorCode } from '@shared/protocol';

export type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode };