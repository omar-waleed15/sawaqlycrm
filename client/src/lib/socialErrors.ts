import { ApiError } from '@/lib/api';

/** The next step a social error message can offer as a button. */
export type SocialErrorAction = 'import_today' | 'refresh';

export interface SocialErrorHelp {
  /** What went wrong and what to do, in the user's language. */
  message: string;
  action?: SocialErrorAction;
  /** The server's own wording, for the tooltip. */
  detail?: string;
}

type Translate = (key: string, replacements?: Record<string, string | number>) => string;

/** Codes the server sends (see classifyOutstandError) that have their own explanation. */
const ACTIONS: Record<string, SocialErrorAction | undefined> = {
  post_not_imported: 'import_today',
  post_not_found: 'refresh',
  network: 'refresh',
  token_expired: undefined,
  rate_limited: undefined,
  platform_unavailable: undefined,
  outstand_unreachable: undefined,
  comments_not_supported: undefined,
  reply_window_closed: undefined,
  private_reply_used: undefined,
  dm_messaging_disabled: undefined,
  hide_not_supported: undefined,
  permission_denied: undefined,
  outstand_auth: undefined,
};

/** Explains a failed social action (reply, import, hide…) and, where one helps, offers the next step. */
export function describeSocialError(err: unknown, t: Translate, fallback: string): SocialErrorHelp {
  const detail = err instanceof Error ? err.message : undefined;
  const code = err instanceof ApiError ? err.code : undefined;
  if (code && code in ACTIONS) {
    const key = `social.err.${code}`;
    const message = t(key);
    if (message !== key) return { message, action: ACTIONS[code], detail };
  }
  return { message: detail || fallback, detail };
}
