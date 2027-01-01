export type ApiErrorCode =
  | "account_not_allowed"
  | "accounts_used_up"
  | "app_not_found"
  | "connect_busy"
  | "connect_denied"
  | "connect_expired"
  | "context_length_exceeded"
  | "conversation_busy"
  | "conversation_moved_on"
  | "conversation_not_found"
  | "credits_not_allowed"
  | "extension_offline"
  | "flow_failed"
  | "flow_minors_refusal"
  | "flow_policy"
  | "flow_quota"
  | "flow_timeout"
  | "forbidden"
  | "invalid_api_key"
  | "invalid_request"
  | "line_full"
  | "model_not_found"
  | "not_found"
  | "page_failed"
  | "permission_missing"
  | "request_already_finished"
  | "request_id_used"
  | "request_not_finished"
  | "request_not_found"
  | "request_stopped"
  | "server_error"
  | "site_warning"
  | "unsupported_parameter"
  | "video_limit"
  | "warning_changed";

const STATUS: ReadonlyMap<ApiErrorCode, number> = new Map([
  ["account_not_allowed", 403],
  // Not 429, which libraries wait for and send again.
  ["accounts_used_up", 403],
  ["app_not_found", 404],
  ["connect_busy", 409],
  ["connect_denied", 403],
  ["connect_expired", 410],
  ["context_length_exceeded", 400],
  ["conversation_busy", 409],
  ["conversation_moved_on", 400],
  ["conversation_not_found", 404],
  ["credits_not_allowed", 403],
  ["extension_offline", 503],
  ["flow_failed", 422],
  ["flow_minors_refusal", 422],
  ["flow_policy", 422],
  ["flow_quota", 422],
  ["flow_timeout", 422],
  ["forbidden", 403],
  ["invalid_api_key", 401],
  ["invalid_request", 400],
  ["line_full", 429],
  ["model_not_found", 404],
  ["not_found", 404],
  ["page_failed", 422],
  ["permission_missing", 403],
  ["request_already_finished", 409],
  ["request_id_used", 409],
  ["request_not_finished", 409],
  ["request_not_found", 404],
  // Not 5xx, or a client that ignores `x-should-retry` would send what the user just stopped again.
  ["request_stopped", 422],
  ["server_error", 500],
  ["site_warning", 403],
  ["unsupported_parameter", 400],
  // Not 429, which libraries wait for and send again.
  ["video_limit", 403],
  ["warning_changed", 409],
]);

/** Every code that an answer can carry. */
export const ERROR_CODES: readonly ApiErrorCode[] = [...STATUS.keys()];

/**
 * The OpenAI libraries repeat a failed request by themselves, which here could send a message a
 * second time. So only these, where nothing was sent, may be repeated.
 */
const REPEATABLE: ReadonlySet<ApiErrorCode> = new Set([
  "conversation_busy",
  "extension_offline",
  "line_full",
]);

export class ApiError extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.code = code;
  }

  get status(): number {
    return STATUS.get(this.code) ?? 500;
  }

  get isRepeatable(): boolean {
    return REPEATABLE.has(this.code);
  }

  /** The `error` object of the OpenAI API. */
  get body(): { code: ApiErrorCode; message: string; param: null; type: string } {
    const type = this.status >= 500 ? "server_error" : "invalid_request_error";
    return { code: this.code, message: this.message, param: null, type };
  }
}

export const toApiError = (error: unknown): ApiError =>
  error instanceof ApiError
    ? error
    : new ApiError("server_error", error instanceof Error ? error.message : String(error));
