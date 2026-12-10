'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  ReactNode,
} from 'react';
import { useAuth } from '@/lib/auth';
import { featureAccessApi } from '@/lib/api';

export interface RouteWorkspaceEntry {
  href: string;
  featureKey: string;
}

/**
 * Primary workspace routes in display priority order used to find a safe landing route
 * when `/dashboard` or a deep-linked route is disabled by the Owner.
 */
export const ORDERED_WORKSPACE_ROUTES: readonly RouteWorkspaceEntry[] = [
  { href: '/dashboard', featureKey: 'dashboard' },
  { href: '/dashboard/tasks', featureKey: 'tasks' },
  { href: '/dashboard/social', featureKey: 'social' },
  { href: '/dashboard/content', featureKey: 'content' },
  { href: '/dashboard/reminders', featureKey: 'reminders' },
  { href: '/dashboard/chat', featureKey: 'chat' },
  { href: '/dashboard/client-chat', featureKey: 'client_chat' },
  { href: '/dashboard/team', featureKey: 'team' },
  { href: '/dashboard/finance', featureKey: 'finance' },
  { href: '/dashboard/my-salary', featureKey: 'my_salary' },
  { href: '/dashboard/clients', featureKey: 'clients' },
  { href: '/dashboard/closed-clients', featureKey: 'closed_clients' },
  { href: '/dashboard/reports', featureKey: 'reports' },
  { href: '/dashboard/ideas', featureKey: 'ideas' },
  { href: '/dashboard/calendar', featureKey: 'calendar' },
  { href: '/dashboard/sales-calendar', featureKey: 'sales_calendar' },
  { href: '/dashboard/campaigns', featureKey: 'campaigns' },
  { href: '/dashboard/notes', featureKey: 'notes' },
  { href: '/dashboard/roles', featureKey: 'roles' },
  { href: '/dashboard/profile', featureKey: 'profile' },
  { href: '/dashboard/settings', featureKey: 'settings' },
];

interface RouteFeatureRule {
  match: (pathname: string) => boolean;
  /** Any one of these keys grants access to the route (empty => always allowed) */
  anyOf: string[];
}

const ROUTE_FEATURE_RULES: RouteFeatureRule[] = [
  {
    match: (p) => /^\/dashboard\/closed-clients\/[^/]+\/onboarding/.test(p),
    anyOf: ['closed_clients.onboarding'],
  },
  {
    match: (p) => /^\/dashboard\/clients\/[^/]+\/onboarding/.test(p),
    anyOf: ['closed_clients.onboarding', 'clients'],
  },
  {
    match: (p) => p === '/dashboard/tasks/create' || /^\/dashboard\/tasks\/[^/]+\/edit/.test(p),
    anyOf: ['tasks.action.manage'],
  },
  {
    match: (p) => p.startsWith('/dashboard/daily'),
    anyOf: ['tasks.daily', 'tasks'],
  },
  {
    match: (p) => p.startsWith('/dashboard/social/callback'),
    anyOf: ['social.action.manage_accounts', 'social'],
  },
  { match: (p) => p.startsWith('/dashboard/tasks'), anyOf: ['tasks'] },
  { match: (p) => p.startsWith('/dashboard/social'), anyOf: ['social'] },
  { match: (p) => p.startsWith('/dashboard/content'), anyOf: ['content'] },
  { match: (p) => p.startsWith('/dashboard/reminders'), anyOf: ['reminders'] },
  { match: (p) => p.startsWith('/dashboard/client-chat'), anyOf: ['client_chat'] },
  { match: (p) => p.startsWith('/dashboard/chat'), anyOf: ['chat'] },
  { match: (p) => p.startsWith('/dashboard/team'), anyOf: ['team'] },
  { match: (p) => p.startsWith('/dashboard/finance'), anyOf: ['finance'] },
  { match: (p) => p.startsWith('/dashboard/my-salary'), anyOf: ['my_salary'] },
  { match: (p) => p.startsWith('/dashboard/clients'), anyOf: ['clients'] },
  { match: (p) => p.startsWith('/dashboard/closed-clients'), anyOf: ['closed_clients'] },
  { match: (p) => p.startsWith('/dashboard/reports'), anyOf: ['reports'] },
  { match: (p) => p.startsWith('/dashboard/ideas'), anyOf: ['ideas'] },
  { match: (p) => p.startsWith('/dashboard/sales-calendar'), anyOf: ['sales_calendar'] },
  { match: (p) => p.startsWith('/dashboard/calendar'), anyOf: ['calendar'] },
  { match: (p) => p.startsWith('/dashboard/campaigns'), anyOf: ['campaigns'] },
  { match: (p) => p.startsWith('/dashboard/notes'), anyOf: ['notes'] },
  { match: (p) => p.startsWith('/dashboard/roles'), anyOf: ['roles'] },
  { match: (p) => p.startsWith('/dashboard/profile'), anyOf: ['profile'] },
  { match: (p) => p.startsWith('/dashboard/settings'), anyOf: ['settings'] },
  { match: (p) => p === '/dashboard' || p === '/dashboard/', anyOf: ['dashboard'] },
];

export function resolveFirstAllowedRouteFromMap(
  role: string | undefined,
  features: Record<string, boolean> | undefined
): string | null {
  if (!role || role === 'client') return null;
  if (role === 'owner') return '/dashboard';
  if (!features) return '/dashboard';

  for (const entry of ORDERED_WORKSPACE_ROUTES) {
    if (features[entry.featureKey]) {
      return entry.href;
    }
  }
  return null;
}

interface FeatureAccessContextValue {
  features: Record<string, boolean>;
  featuresReady: boolean;
  hasFeature: (key: string) => boolean;
  hasAnyFeature: (keys: string[]) => boolean;
  canAccessRoute: (pathname: string) => boolean;
  getFirstAllowedRoute: () => string | null;
  refreshFeatures: () => Promise<void>;
}

const FeatureAccessContext = createContext<FeatureAccessContextValue>({
  features: {},
  featuresReady: false,
  hasFeature: () => false,
  hasAnyFeature: () => false,
  canAccessRoute: () => true,
  getFirstAllowedRoute: () => '/dashboard',
  refreshFeatures: async () => {},
});

export function FeatureAccessProvider({ children }: { children: ReactNode }) {
  const { user, setUser } = useAuth();
  const [liveState, setLiveState] = useState<{
    userId: string;
    features: Record<string, boolean> | null;
    ready: boolean;
  } | null>(null);
  const lastFetchRef = useRef<number>(0);

  const refreshFeatures = useCallback(async (force = false) => {
    if (!user || user.role === 'client') return;
    const now = Date.now();
    if (!force && now - lastFetchRef.current < 10_000) return;
    lastFetchRef.current = now;

    try {
      const res = await featureAccessApi.me();
      if (res?.features) {
        // Re-checked on every window focus: only publish a new user when permissions actually changed,
        // otherwise every page that reloads on user changes would reload each time the tab is focused.
        if (JSON.stringify(res.features) === JSON.stringify(user.features)) {
          setLiveState((prev) =>
            prev?.userId === user.id && prev.ready ? prev : { userId: user.id, features: res.features, ready: true }
          );
          return;
        }
        setLiveState({ userId: user.id, features: res.features, ready: true });
        setUser({ ...user, features: res.features });
      }
    } catch {
      // Keep cached features on transient network failure
      if (user.features) {
        setLiveState({ userId: user.id, features: user.features, ready: true });
      }
    }
  }, [user, setUser]);

  // Initial sync if /login payload lacked features + refresh on window focus / owner save event
  useEffect(() => {
    if (!user || user.role === 'client') return;
    let initTimer: ReturnType<typeof setTimeout> | null = null;
    if (!user.features) {
      initTimer = setTimeout(() => {
        void refreshFeatures(true);
      }, 0);
    }

    const onFocus = () => {
      void refreshFeatures(false);
    };
    const onPolicyUpdated = () => {
      void refreshFeatures(true);
    };

    window.addEventListener('focus', onFocus);
    window.addEventListener('crm-features-updated', onPolicyUpdated);
    return () => {
      if (initTimer) clearTimeout(initTimer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('crm-features-updated', onPolicyUpdated);
    };
  }, [user, refreshFeatures]);

  const effectiveFeatures = useMemo<Record<string, boolean>>(() => {
    if (!user) return {};
    if (liveState?.userId === user.id && liveState.features) {
      return liveState.features;
    }
    return user.features || {};
  }, [user, liveState]);

  const featuresReady = useMemo<boolean>(() => {
    if (!user) return false;
    if (user.role === 'owner' || user.role === 'client') return true;
    if (user.features) return true;
    return liveState?.userId === user.id && liveState.ready;
  }, [user, liveState]);

  const hasFeature = useCallback(
    (key: string): boolean => {
      if (!user || user.role === 'client') return false;
      if (user.role === 'owner') return true;
      return Boolean(effectiveFeatures[key]);
    },
    [user, effectiveFeatures]
  );

  const hasAnyFeature = useCallback(
    (keys: string[]): boolean => {
      if (!user || user.role === 'client') return false;
      if (user.role === 'owner') return true;
      return keys.some((k) => Boolean(effectiveFeatures[k]));
    },
    [user, effectiveFeatures]
  );

  const canAccessRoute = useCallback(
    (pathname: string): boolean => {
      if (!user) return false;
      if (user.role === 'owner') return true;
      if (user.role === 'client') return false;
      if (!featuresReady && Object.keys(effectiveFeatures).length === 0) return true;

      const rule = ROUTE_FEATURE_RULES.find((r) => r.match(pathname));
      if (!rule || rule.anyOf.length === 0) return true;
      return rule.anyOf.some((k) => Boolean(effectiveFeatures[k]));
    },
    [user, featuresReady, effectiveFeatures]
  );

  const getFirstAllowedRoute = useCallback(
    () => resolveFirstAllowedRouteFromMap(user?.role, effectiveFeatures),
    [user?.role, effectiveFeatures]
  );

  const value = useMemo(
    () => ({
      features: effectiveFeatures,
      featuresReady,
      hasFeature,
      hasAnyFeature,
      canAccessRoute,
      getFirstAllowedRoute,
      refreshFeatures: () => refreshFeatures(true),
    }),
    [effectiveFeatures, featuresReady, hasFeature, hasAnyFeature, canAccessRoute, getFirstAllowedRoute, refreshFeatures]
  );

  return (
    <FeatureAccessContext.Provider value={value}>
      {children}
    </FeatureAccessContext.Provider>
  );
}

export function useFeatureAccess() {
  return useContext(FeatureAccessContext);
}

/**
 * Automatically switches a multi-tab state to the first enabled tab whenever the
 * currently selected tab becomes disabled or unavailable under the user's feature policy.
 */
export function useEnsureAllowedTab<T extends string>(
  allowedTabs: readonly T[],
  activeTab: T,
  setActiveTab: (next: T) => void
) {
  useEffect(() => {
    if (allowedTabs.length === 0) return;
    if (!allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs[0]);
    }
  }, [allowedTabs, activeTab, setActiveTab]);
}
