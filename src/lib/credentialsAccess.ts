import { supabaseAdmin } from './supabase';

export const CREDENTIALS_ACCESS_SETTINGS_KEY = 'social_credentials_access';

export const GRANTABLE_ROLES = [
  'team_leader',
  'account_manager',
  'moderation',
  'content_creator',
  'content_creator_intern',
  'sales',
  'graphic_designer',
  'video_editor',
  'reel_maker',
  'developer',
  'member',
  'hr',
] as const;

export interface SocialCredentialsAccessPolicy {
  allowed_roles: string[];
  allowed_user_ids: string[];
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GRANTABLE_ROLE_SET = new Set<string>(GRANTABLE_ROLES);

/**
 * Validate and deduplicate a social credentials access policy object.
 */
export function sanitizeAccessPolicy(input: unknown): SocialCredentialsAccessPolicy {
  if (!input || typeof input !== 'object') {
    return { allowed_roles: [], allowed_user_ids: [] };
  }

  const raw = input as Record<string, unknown>;
  const rawRoles = Array.isArray(raw.allowed_roles) ? raw.allowed_roles : [];
  const rawUserIds = Array.isArray(raw.allowed_user_ids) ? raw.allowed_user_ids : [];

  const allowed_roles = Array.from(
    new Set(
      rawRoles
        .filter((r): r is string => typeof r === 'string')
        .map((r) => r.trim())
        .filter((r) => GRANTABLE_ROLE_SET.has(r))
    )
  );

  const allowed_user_ids = Array.from(
    new Set(
      rawUserIds
        .filter((id): id is string => typeof id === 'string')
        .map((id) => id.trim())
        .filter((id) => UUID_REGEX.test(id))
    )
  );

  return { allowed_roles, allowed_user_ids };
}

/**
 * Load the owner-configured access policy from system_settings.
 * Defaults to empty arrays (owner-only) when unset.
 */
export async function getSocialCredentialsAccessPolicy(): Promise<SocialCredentialsAccessPolicy> {
  const { data, error } = await supabaseAdmin
    .from('system_settings')
    .select('value')
    .eq('key', CREDENTIALS_ACCESS_SETTINGS_KEY)
    .maybeSingle();

  if (error || !data?.value) {
    return { allowed_roles: [], allowed_user_ids: [] };
  }

  try {
    return sanitizeAccessPolicy(JSON.parse(data.value));
  } catch {
    return { allowed_roles: [], allowed_user_ids: [] };
  }
}

/**
 * Persist the owner-configured access policy into system_settings.
 */
export async function saveSocialCredentialsAccessPolicy(
  input: unknown
): Promise<SocialCredentialsAccessPolicy> {
  const sanitized = sanitizeAccessPolicy(input);

  const { error } = await supabaseAdmin
    .from('system_settings')
    .upsert(
      {
        key: CREDENTIALS_ACCESS_SETTINGS_KEY,
        value: JSON.stringify(sanitized),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

  if (error) {
    throw new Error(error.message);
  }

  return sanitized;
}

/**
 * Evaluate whether a user is allowed to view and edit client FB/IG/TT credentials.
 * Owners always have access; client portal accounts never have access.
 */
export function canAccessSocialCredentials(
  user: { id: string; role: string } | undefined,
  policy: SocialCredentialsAccessPolicy
): boolean {
  if (!user || user.role === 'client') return false;
  if (user.role === 'owner') return true;
  return (
    policy.allowed_roles.includes(user.role) ||
    policy.allowed_user_ids.includes(user.id)
  );
}
