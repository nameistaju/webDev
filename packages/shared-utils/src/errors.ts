import type { ErrorCode, ExtensionResponse } from '@wis/shared-types';

export function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return 'Unknown internal error';
}

export function createSuccessResponse<T>(requestId: string, data: T): ExtensionResponse<T> {
  return {
    ok: true,
    requestId,
    data,
  };
}

export function createErrorResponse(
  requestId: string,
  code: ErrorCode,
  message: string,
): ExtensionResponse<never> {
  return {
    ok: false,
    requestId,
    error: { code, message },
  };
}
