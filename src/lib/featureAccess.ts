import { supabaseAdmin } from './supabase';
import {
  FEATURE_CATALOG,
  FEATURE_CATALOG_MAP,
  GRANTABLE_FEATURE_ROLES,
  GrantableFeatureRole,
  VALID_FEATURE_KEYS,
} from './featureCatalog';

export const FEATURE_ACCESS_SETTINGS_KEY = 'crm_feature_access_policy';

export type FeatureUserOverride = 'allow' | 'deny';

export interface FeatureAccessPolicy {
  version: number;
  updated_at: string;
  updated_by?: string | null;
  /** Role baseline overrides: missing role/key falls back to FEATURE_CATALOG defaultRoles */
  roles: Record<string, Record<string, boolean>>;
  /** Per-user explicit tri-state overrides ('allow' | 'deny'; omitted => 'inherit') */
  users: Record<string, Record<string, FeatureUserOverride>>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GRANTABLE_ROLE_SET = new Set<string>(GRANTABLE_FEATURE_ROLES);

// Lightweight server memory cache so route middleware avoids repeated DB round-trips per burst
const CACHE_TTL_MS = 10_000;
let cachedPolicy: FeatureAccessPolicy | null = null;
let cachedAt = 0;

/**
 * Build factory-default role map directly from FEATURE_CATALOG.
 */
export function buildDefaultRoleFeatures(): Record<string, Record<string, boolean>> {
  const roles: Record<string, Record<string, boolean>> = {};
  for (const role of GRANTABLE_FEATURE_ROLES) {
    roles[role] = {};
  }
  for (const item of FEATURE_CATALOG) {
    const allowedSet = new Set<string>(item.defaultRoles);
    for (const role of GRANTABLE_FEATURE_ROLES) {
      roles[role][item.key] = allowedSet.has(role);
    }
  }
  return roles;
}

export function createDefaultFeatureAccessPolicy(): FeatureAccessPolicy {
  return {
    version: 1,
    updated_at: new Date().toISOString(),
    updated_by: null,
    roles: buildDefaultRoleFeatures(),
    users: {},
  };
}

/**
 * Validate, backfill missing catalog keys with defaults, and prune stale keys/UUIDs.
 */
export function sanitizeFeatureAccessPolicy(input: unknown): FeatureAccessPolicy {
  const defaults = createDefaultFeatureAccessPolicy();
  if (!input || typeof input !== 'object') {
    return defaults;
  }

  const raw = input as Record<string, unknown>;
  const rawRoles = raw.roles && typeof raw.roles === 'object' ? (raw.roles as Record<string, unknown>) : {};
  const rawUsers = raw.users && typeof raw.users === 'object' ? (raw.users as Record<string, unknown>) : {};

  // Merge each role against defaults so newly added catalog items always receive baseline defaults
  const roles: Record<string, Record<string, boolean>> = defaults.roles;
  for (const role of GRANTABLE_FEATURE_ROLES) {
    const incomingRoleMap = rawRoles[role];
    if (incomingRoleMap && typeof incomingRoleMap === 'object') {
      const roleRecord = incomingRoleMap as Record<string, unknown>;
      for (const [key, val] of Object.entries(roleRecord)) {
        if (VALID_FEATURE_KEYS.has(key) && typeof val === 'boolean') {
          roles[role][key] = val;
        }
      }
    }
  }

  // Keep only valid UUID user IDs and valid 'allow' | 'deny' feature overrides
  const users: Record<string, Record<string, FeatureUserOverride>> = {};
  for (const [userId, incomingUserMap] of Object.entries(rawUsers)) {
    const cleanId = userId.trim();
    if (!UUID_REGEX.test(cleanId)) continue;
    if (!incomingUserMap || typeof incomingUserMap !== 'object') continue;

    const cleanOverrides: Record<string, FeatureUserOverride> = {};
    for (const [key, val] of Object.entries(incomingUserMap as Record<string, unknown>)) {
      if (!VALID_FEATURE_KEYS.has(key)) continue;
      if (val === 'allow' || val === 'deny') {
        cleanOverrides[key] = val;
      }
    }
    if (Object.keys(cleanOverrides).length > 0) {
      users[cleanId] = cleanOverrides;
    }
  }

  const version = typeof raw.version === 'number' && Number.isFinite(raw.version) ? raw.version : 1;
  const updated_at = typeof raw.updated_at === 'string' && raw.updated_at ? raw.updated_at : defaults.updated_at;
  const updated_by = typeof raw.updated_by === 'string' ? raw.updated_by : null;

  return {
    version,
    updated_at,
    updated_by,
    roles,
    users,
  };
}

export function invalidateFeaturePolicyCache(): void {
  cachedPolicy = null;
  cachedAt = 0;
}

/**
 * Load current FeatureAccessPolicy from Supabase system_settings (cached 10s).
 */
export async function getFeatureAccessPolicy(): Promise<FeatureAccessPolicy> {
  if (cachedPolicy && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedPolicy;
  }

  const { data, error } = await supabaseAdmin
    .from('system_settings')
    .select('value')
    .eq('key', FEATURE_ACCESS_SETTINGS_KEY)
    .maybeSingle();

  if (error || !data?.value) {
    const fallback = createDefaultFeatureAccessPolicy();
    cachedPolicy = fallback;
    cachedAt = Date.now();
    return fallback;
  }

  try {
    const parsed = sanitizeFeatureAccessPolicy(JSON.parse(data.value));
    cachedPolicy = parsed;
    cachedAt = Date.now();
    return parsed;
  } catch {
    const fallback = createDefaultFeatureAccessPolicy();
    cachedPolicy = fallback;
    cachedAt = Date.now();
    return fallback;
  }
}

/**
 * Persist sanitized FeatureAccessPolicy into system_settings and write an audit log entry.
 */
export async function saveFeatureAccessPolicy(
  input: unknown,
  changedByUserId?: string | null,
  actionLabel = 'update_policy'
): Promise<FeatureAccessPolicy> {
  const current = await getFeatureAccessPolicy();
  const sanitized = sanitizeFeatureAccessPolicy(input);
  sanitized.version = (current.version || 1) + 1;
  sanitized.updated_at = new Date().toISOString();
  sanitized.updated_by = changedByUserId || null;

  const { error } = await supabaseAdmin
    .from('system_settings')
    .upsert(
      {
        key: FEATURE_ACCESS_SETTINGS_KEY,
        value: JSON.stringify(sanitized),
        updated_at: sanitized.updated_at,
      },
      { onConflict: 'key' }
    );

  if (error) {
    throw new Error(`Failed to save feature access policy: ${error.message}`);
  }

  // Best-effort audit record (table might not exist yet if SQL migration not yet run)
  try {
    await supabaseAdmin.from('feature_access_audit_logs').insert({
      changed_by: changedByUserId || null,
      action: actionLabel,
      summary: {
        version: sanitized.version,
        overridden_users_count: Object.keys(sanitized.users).length,
      },
    });
  } catch {
    // Non-blocking
  }

  cachedPolicy = sanitized;
  cachedAt = Date.now();
  return sanitized;
}

/**
 * Resolve every catalog key to an effective boolean for a given user.
 * Rules:
 *  1. owner -> always true for all features
 *  2. client -> always false for internal CRM features (Client Portal has its own route group)
 *  3. Per-user override ('allow' | 'deny') takes precedence over role baseline
 *  4. Parent -> child cascade: if any ancestor resolves to false, all descendants resolve to false
 */
export function resolveFeaturesFromPolicy(
  user: { id?: string; role: string } | null | undefined,
  policy: FeatureAccessPolicy
): Record<string, boolean> {
  const resolved: Record<string, boolean> = {};

  if (!user) {
    for (const item of FEATURE_CATALOG) resolved[item.key] = false;
    return resolved;
  }

  if (user.role === 'owner') {
    for (const item of FEATURE_CATALOG) resolved[item.key] = true;
    return resolved;
  }

  if (user.role === 'client' || !GRANTABLE_ROLE_SET.has(user.role)) {
    for (const item of FEATURE_CATALOG) resolved[item.key] = false;
    return resolved;
  }

  const roleBaseline = policy.roles[user.role] || {};
  const userOverrides = user.id ? policy.users[user.id] || {} : {};

  // Step A: resolve raw value per key (user override -> role stored -> catalog default)
  const rawMap: Record<string, boolean> = {};
  for (const item of FEATURE_CATALOG) {
    const override = userOverrides[item.key];
    if (override === 'allow') {
      rawMap[item.key] = true;
    } else if (override === 'deny') {
      rawMap[item.key] = false;
    } else if (typeof roleBaseline[item.key] === 'boolean') {
      rawMap[item.key] = roleBaseline[item.key];
    } else {
      rawMap[item.key] = (item.defaultRoles as readonly string[]).includes(user.role);
    }
  }

  // Step B: enforce strict parent -> child cascade (memoized recursive lookup)
  const memo: Record<string, boolean> = {};
  const resolveNode = (key: string): boolean => {
    if (key in memo) return memo[key];
    const item = FEATURE_CATALOG_MAP.get(key);
    if (!item) {
      memo[key] = false;
      return false;
    }
    if (!rawMap[key]) {
      memo[key] = false;
      return false;
    }
    if (item.parentKey) {
      const parentAllowed = resolveNode(item.parentKey);
      memo[key] = parentAllowed && Boolean(rawMap[key]);
      return memo[key];
    }
    memo[key] = true;
    return true;
  };

  for (const item of FEATURE_CATALOG) {
    resolved[item.key] = resolveNode(item.key);
  }

  return resolved;
}

export async function resolveUserFeatures(
  user: { id?: string; role: string } | null | undefined
): Promise<Record<string, boolean>> {
  if (!user) return resolveFeaturesFromPolicy(null, createDefaultFeatureAccessPolicy());
  if (user.role === 'owner') {
    return resolveFeaturesFromPolicy(user, createDefaultFeatureAccessPolicy());
  }
  const policy = await getFeatureAccessPolicy();
  return resolveFeaturesFromPolicy(user, policy);
}

export async function isFeatureEnabledForUser(
  user: { id?: string; role: string } | null | undefined,
  featureKey: string
): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'owner') return true;
  const resolved = await resolveUserFeatures(user);
  return Boolean(resolved[featureKey]);
}

export async function isAnyFeatureEnabledForUser(
  user: { id?: string; role: string } | null | undefined,
  featureKeys: string[]
): Promise<boolean> {
  if (!user) return false;
  if (user.role === 'owner') return true;
  const resolved = await resolveUserFeatures(user);
  return featureKeys.some((k) => Boolean(resolved[k]));
}
