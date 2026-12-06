'use client';

import { useEffect, useMemo, useState } from 'react';
import { featureAccessApi } from '@/lib/api';
import { useLanguage } from '@/lib/i18n';
import { useFeatureAccess } from '@/lib/featureAccess';
import {
  FeatureAccessPolicy,
  FeatureCatalogItem,
  FeatureUserOverride,
  UserRole,
} from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Lock,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Users,
  Loader2,
  Unlock,
  EyeOff,
} from 'lucide-react';

interface PolicyMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatar_url?: string | null;
}

interface FeatureAccessControlPanelProps {
  initialUserId?: string;
}

interface TreeNode {
  item: FeatureCatalogItem;
  depth: number;
  children: TreeNode[];
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

function clonePolicy(p: FeatureAccessPolicy): FeatureAccessPolicy {
  return JSON.parse(JSON.stringify(p));
}

function buildTree(catalog: FeatureCatalogItem[]): TreeNode[] {
  const byParent = new Map<string | null, FeatureCatalogItem[]>();
  for (const item of catalog) {
    const bucket = byParent.get(item.parentKey) || [];
    bucket.push(item);
    byParent.set(item.parentKey, bucket);
  }

  const walk = (parentKey: string | null, depth: number): TreeNode[] => {
    const items = byParent.get(parentKey) || [];
    return items.map((item) => ({
      item,
      depth,
      children: walk(item.key, depth + 1),
    }));
  };

  return walk(null, 0);
}

function flattenTree(nodes: TreeNode[]): TreeNode[] {
  const result: TreeNode[] = [];
  const visit = (list: TreeNode[]) => {
    for (const node of list) {
      result.push(node);
      if (node.children.length > 0) visit(node.children);
    }
  };
  visit(nodes);
  return result;
}

function collectDescendantKeys(node: TreeNode): string[] {
  const keys: string[] = [];
  for (const child of node.children) {
    keys.push(child.item.key);
    keys.push(...collectDescendantKeys(child));
  }
  return keys;
}

export default function FeatureAccessControlPanel({
  initialUserId,
}: FeatureAccessControlPanelProps) {
  const { t, locale } = useLanguage();
  const isAr = locale === 'ar';
  const { refreshFeatures } = useFeatureAccess();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedBanner, setSavedBanner] = useState('');

  const [catalog, setCatalog] = useState<FeatureCatalogItem[]>([]);
  const [rolesList, setRolesList] = useState<string[]>([]);
  const [users, setUsers] = useState<PolicyMember[]>([]);
  const [policy, setPolicy] = useState<FeatureAccessPolicy | null>(null);
  const [initialPolicy, setInitialPolicy] = useState<FeatureAccessPolicy | null>(null);

  const [mode, setMode] = useState<'role' | 'user'>(initialUserId ? 'user' : 'role');
  const [selectedRole, setSelectedRole] = useState<string>('team_leader');
  const [selectedUserId, setSelectedUserId] = useState<string>(initialUserId || '');

  const [featureSearch, setFeatureSearch] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [onlyModified, setOnlyModified] = useState(false);
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        setErrorMsg('');
        const res = await featureAccessApi.getPolicy();
        if (!active) return;

        setCatalog(res.catalog || []);
        setRolesList(res.roles || []);
        setUsers(res.users || []);
        setPolicy(clonePolicy(res.policy));
        setInitialPolicy(clonePolicy(res.policy));

        if (res.roles && res.roles.length > 0 && !res.roles.includes(selectedRole)) {
          setSelectedRole(res.roles[0]);
        }
        if (initialUserId && (res.users || []).some((u) => u.id === initialUserId)) {
          setSelectedUserId(initialUserId);
          setMode('user');
        } else if (!selectedUserId && (res.users || []).length > 0) {
          setSelectedUserId(res.users[0].id);
        }

        // Expand modules cleanly when navigating directly for a specific member
        if (initialUserId) {
          const allOpen: Record<string, boolean> = {};
          for (const item of res.catalog || []) {
            if (!item.parentKey) allOpen[item.key] = true;
          }
          setExpandedModules(allOpen);
        }
      } catch (err: unknown) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load feature access policy');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUserId]);

  const catalogByKey = useMemo(() => {
    const map = new Map<string, FeatureCatalogItem>();
    for (const item of catalog) map.set(item.key, item);
    return map;
  }, [catalog]);

  const moduleTrees = useMemo(() => buildTree(catalog), [catalog]);

  const hasChanges = useMemo(() => {
    if (!policy || !initialPolicy) return false;
    return JSON.stringify({ roles: policy.roles, users: policy.users }) !==
      JSON.stringify({ roles: initialPolicy.roles, users: initialPolicy.users });
  }, [policy, initialPolicy]);

  const selectedMember = useMemo(
    () => users.find((u) => u.id === selectedUserId) || null,
    [users, selectedUserId]
  );

  // Resolve effective access for any role baseline (accounting for ancestor lock)
  const getRoleRaw = (roleKey: string, featureKey: string): boolean => {
    if (!policy) return false;
    const roleMap = policy.roles[roleKey];
    if (roleMap && typeof roleMap[featureKey] === 'boolean') return roleMap[featureKey];
    const item = catalogByKey.get(featureKey);
    return item ? item.defaultRoles.includes(roleKey) : false;
  };

  const isRoleEffective = (roleKey: string, featureKey: string): boolean => {
    let curr: FeatureCatalogItem | undefined = catalogByKey.get(featureKey);
    while (curr) {
      if (!getRoleRaw(roleKey, curr.key)) return false;
      curr = curr.parentKey ? catalogByKey.get(curr.parentKey) : undefined;
    }
    return true;
  };

  // Resolve effective access for a specific user (override + role fallback + parent cascade)
  const getUserOverride = (userId: string, featureKey: string): FeatureUserOverride | 'inherit' => {
    const override = policy?.users[userId]?.[featureKey];
    return override === 'allow' || override === 'deny' ? override : 'inherit';
  };

  const getUserRaw = (member: PolicyMember, featureKey: string): boolean => {
    const override = getUserOverride(member.id, featureKey);
    if (override === 'allow') return true;
    if (override === 'deny') return false;
    return getRoleRaw(member.role, featureKey);
  };

  const isUserEffective = (member: PolicyMember, featureKey: string): boolean => {
    let curr: FeatureCatalogItem | undefined = catalogByKey.get(featureKey);
    while (curr) {
      if (!getUserRaw(member, curr.key)) return false;
      curr = curr.parentKey ? catalogByKey.get(curr.parentKey) : undefined;
    }
    return true;
  };

  const isAnyAncestorBlockedForRole = (roleKey: string, item: FeatureCatalogItem): boolean => {
    let currKey = item.parentKey;
    while (currKey) {
      if (!getRoleRaw(roleKey, currKey)) return true;
      currKey = catalogByKey.get(currKey)?.parentKey || null;
    }
    return false;
  };

  const isAnyAncestorBlockedForUser = (member: PolicyMember, item: FeatureCatalogItem): boolean => {
    let currKey = item.parentKey;
    while (currKey) {
      if (!getUserRaw(member, currKey)) return true;
      currKey = catalogByKey.get(currKey)?.parentKey || null;
    }
    return false;
  };

  // Mutations
  const toggleRoleFeature = (roleKey: string, featureKey: string, nextVal: boolean) => {
    setPolicy((prev) => {
      if (!prev) return prev;
      const roleMap = { ...(prev.roles[roleKey] || {}) };
      roleMap[featureKey] = nextVal;
      return {
        ...prev,
        roles: {
          ...prev.roles,
          [roleKey]: roleMap,
        },
      };
    });
    setSavedBanner('');
  };

  const setRoleBranchState = (roleKey: string, node: TreeNode, nextVal: boolean) => {
    const descendantKeys = collectDescendantKeys(node);
    setPolicy((prev) => {
      if (!prev) return prev;
      const roleMap = { ...(prev.roles[roleKey] || {}) };
      roleMap[node.item.key] = nextVal;
      for (const dk of descendantKeys) {
        roleMap[dk] = nextVal;
      }
      return {
        ...prev,
        roles: {
          ...prev.roles,
          [roleKey]: roleMap,
        },
      };
    });
    setSavedBanner('');
  };

  const setAllForRole = (roleKey: string, nextVal: boolean) => {
    setPolicy((prev) => {
      if (!prev) return prev;
      const roleMap: Record<string, boolean> = {};
      for (const item of catalog) {
        roleMap[item.key] = nextVal;
      }
      return {
        ...prev,
        roles: {
          ...prev.roles,
          [roleKey]: roleMap,
        },
      };
    });
    setSavedBanner('');
  };

  const setUserFeatureOverride = (
    userId: string,
    featureKey: string,
    state: FeatureUserOverride | 'inherit'
  ) => {
    setPolicy((prev) => {
      if (!prev) return prev;
      const nextUsers = { ...prev.users };
      const currentOverrides = { ...(nextUsers[userId] || {}) };
      if (state === 'inherit') {
        delete currentOverrides[featureKey];
      } else {
        currentOverrides[featureKey] = state;
      }
      if (Object.keys(currentOverrides).length === 0) {
        delete nextUsers[userId];
      } else {
        nextUsers[userId] = currentOverrides;
      }
      return { ...prev, users: nextUsers };
    });
    setSavedBanner('');
  };

  const setUserBranchOverride = (
    userId: string,
    node: TreeNode,
    state: FeatureUserOverride | 'inherit'
  ) => {
    const keys = [node.item.key, ...collectDescendantKeys(node)];
    setPolicy((prev) => {
      if (!prev) return prev;
      const nextUsers = { ...prev.users };
      const currentOverrides = { ...(nextUsers[userId] || {}) };
      for (const k of keys) {
        if (state === 'inherit') {
          delete currentOverrides[k];
        } else {
          currentOverrides[k] = state;
        }
      }
      if (Object.keys(currentOverrides).length === 0) {
        delete nextUsers[userId];
      } else {
        nextUsers[userId] = currentOverrides;
      }
      return { ...prev, users: nextUsers };
    });
    setSavedBanner('');
  };

  const handleSave = async () => {
    if (!policy) return;
    try {
      setSaving(true);
      setErrorMsg('');
      const res = await featureAccessApi.updatePolicy({
        roles: policy.roles,
        users: policy.users,
      });
      setPolicy(clonePolicy(res.policy));
      setInitialPolicy(clonePolicy(res.policy));
      await refreshFeatures();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crm-features-updated'));
      }
      setSavedBanner(
        isAr
          ? 'تم حفظ سياسة صلاحيات الميزات وتطبيقها فوراً على المنظمة.'
          : 'Feature access policy saved and applied across the organization.'
      );
      setTimeout(() => setSavedBanner(''), 4000);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save policy');
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    if (!initialPolicy) return;
    setPolicy(clonePolicy(initialPolicy));
    setSavedBanner('');
  };

  const handleReset = async (scope: 'all' | 'role' | 'user') => {
    const confirmText =
      scope === 'all'
        ? isAr
          ? 'إعادة ضبط جميع الأدوار والمستخدمين للإعدادات الافتراضية؟'
          : 'Reset ALL roles and user overrides back to factory CRM defaults?'
        : scope === 'role'
          ? isAr
            ? `إعادة ضبط صلاحيات دور ${t(`role.${selectedRole}`)} للافتراضي؟`
            : `Reset role "${t(`role.${selectedRole}`)}" to factory defaults?`
          : isAr
            ? `مسح جميع التخصيصات الفردية لهذا العضو ليرث صلاحيات دوره؟`
            : `Clear all custom overrides for this team member so they inherit their role defaults?`;

    if (!window.confirm(confirmText)) return;

    try {
      setResetting(true);
      setErrorMsg('');
      const res = await featureAccessApi.resetPolicy({
        scope,
        role: scope === 'role' ? selectedRole : undefined,
        userId: scope === 'user' ? selectedUserId : undefined,
      });
      setPolicy(clonePolicy(res.policy));
      setInitialPolicy(clonePolicy(res.policy));
      await refreshFeatures();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crm-features-updated'));
      }
      setSavedBanner(
        isAr ? 'تمت إعادة الضبط بنجاح.' : 'Permissions reset successfully.'
      );
      setTimeout(() => setSavedBanner(''), 4000);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Reset failed');
    } finally {
      setResetting(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        t(`role.${u.role}`).toLowerCase().includes(q)
    );
  }, [users, memberSearch, t]);

  const filteredModules = useMemo(() => {
    const q = featureSearch.trim().toLowerCase();
    return moduleTrees.filter((root) => {
      const flat = [root, ...flattenTree(root.children)];
      const matchesQuery =
        !q ||
        flat.some(
          (n) =>
            n.item.labelEn.toLowerCase().includes(q) ||
            n.item.labelAr.toLowerCase().includes(q) ||
            n.item.key.toLowerCase().includes(q) ||
            n.item.descriptionEn.toLowerCase().includes(q)
        );
      if (!matchesQuery) return false;

      if (mode === 'user' && onlyModified && selectedMember) {
        return flat.some((n) => getUserOverride(selectedMember.id, n.item.key) !== 'inherit');
      }
      return true;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moduleTrees, featureSearch, mode, onlyModified, selectedMember, policy]);

  const toggleExpandAll = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    for (const root of moduleTrees) {
      next[root.item.key] = expand;
    }
    setExpandedModules(next);
  };

  if (loading || !policy) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground gap-2 text-sm">
        <Loader2 className="size-5 animate-spin text-primary" />
        <span>{isAr ? 'جاري تحميل مصفوفة الصلاحيات...' : 'Loading feature access controls...'}</span>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-start">
      {/* Owner Safe Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50">
        <div className="flex items-start sm:items-center gap-2.5 text-xs text-indigo-950 dark:text-indigo-200">
          <Lock className="size-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5 sm:mt-0" />
          <div>
            <p className="font-bold">
              {isAr
                ? 'حساب المالك (Owner) يمتلك وصولاً كاملاً ولا يمكن إغلاق أي ميزة عنه'
                : 'Owner accounts always keep unrestricted access to all modules, sub-tabs, and this console.'}
            </p>
            <p className="text-[11px] text-indigo-800/80 dark:text-indigo-300/80 mt-0.5">
              {isAr
                ? 'تحكم في كل تبويب رئيسي أو فرعي حسب الدور الوظيفي أو خصصه بشكل فردي لأي عضو في الفريق.'
                : 'Control every Main Tab, Sub-Tab, and Nested Section by Role baseline or override individually per team member.'}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={resetting}
          onClick={() => void handleReset('all')}
          className="text-xs gap-1.5 shrink-0 border-indigo-300 dark:border-indigo-800"
        >
          <RotateCcw className="size-3.5" />
          <span>{isAr ? 'استعادة الافتراضي للنظام' : 'Factory Reset All'}</span>
        </Button>
      </div>

      {errorMsg && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-xs px-3.5 py-2.5 rounded-lg font-medium">
          {errorMsg}
        </div>
      )}

      {savedBanner && (
        <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-xs px-3.5 py-2.5 rounded-lg font-semibold">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      {/* Top Mode Switcher: By Role | By Team Member */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-muted/50 p-1 w-fit">
          <button
            type="button"
            onClick={() => setMode('role')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              mode === 'role'
                ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Shield className="size-3.5" />
            <span>{isAr ? 'حسب الدور الوظيفي' : 'By Role Defaults'}</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('user')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              mode === 'user'
                ? 'bg-background text-[#1D61E7] shadow-xs dark:text-primary'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Users className="size-3.5" />
            <span>{isAr ? 'حسب العضو (تخصيص فردي)' : 'By Team Member'}</span>
            {Object.keys(policy.users).length > 0 && (
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                {Object.keys(policy.users).length}
              </Badge>
            )}
          </button>
        </div>

        {/* Dirty Save Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {hasChanges && (
            <>
              <Badge variant="outline" className="border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 text-[11px]">
                {isAr ? 'تغييرات غير محفوظة' : 'Unsaved changes'}
              </Badge>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDiscard}
                disabled={saving}
                className="text-xs h-8"
              >
                {isAr ? 'تراجع' : 'Discard'}
              </Button>
            </>
          )}
          <Button
            type="button"
            size="sm"
            onClick={() => void handleSave()}
            disabled={saving || !hasChanges}
            className="bg-[#1D61E7] hover:bg-[#1553c7] text-white text-xs font-semibold gap-1.5 h-8 px-4"
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5" />
            )}
            <span>{isAr ? 'حفظ التغييرات' : 'Save Changes'}</span>
          </Button>
        </div>
      </div>

      {/* Selector Panel: Role Pills OR Member List */}
      {mode === 'role' ? (
        <Card className="border-border">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {isAr ? 'اختر الدور لتعديل تبويباته' : 'Select Role to Configure Main Tabs & Sub-Tabs'}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setAllForRole(selectedRole, true)}
                  className="h-7 text-[11px] gap-1"
                >
                  <Unlock className="size-3 text-emerald-600" />
                  <span>{isAr ? 'فتح الكل للدور' : 'Unlock All'}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setAllForRole(selectedRole, false)}
                  className="h-7 text-[11px] gap-1"
                >
                  <EyeOff className="size-3 text-rose-500" />
                  <span>{isAr ? 'إغلاق الكل' : 'Close All'}</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={resetting}
                  onClick={() => void handleReset('role')}
                  className="h-7 text-[11px] gap-1 text-muted-foreground"
                >
                  <RotateCcw className="size-3" />
                  <span>{isAr ? 'إعادة ضبط الدور' : 'Reset Role'}</span>
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
              {rolesList.map((roleKey) => {
                const isSelected = selectedRole === roleKey;
                const mainEnabledCount = moduleTrees.filter((m) =>
                  isRoleEffective(roleKey, m.item.key)
                ).length;
                return (
                  <button
                    key={roleKey}
                    type="button"
                    onClick={() => setSelectedRole(roleKey)}
                    className={`flex flex-col items-start gap-1 p-2.5 rounded-xl border text-start transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#1D61E7] bg-[#1D61E7]/10 text-[#1D61E7] dark:border-primary dark:bg-primary/15 dark:text-primary shadow-xs'
                        : 'border-border bg-background hover:bg-muted/40 text-foreground'
                    }`}
                  >
                    <span className="text-xs font-bold truncate w-full">
                      {t(`role.${roleKey}`) !== `role.${roleKey}` ? t(`role.${roleKey}`) : roleKey}
                    </span>
                    <span className="text-[10px] text-muted-foreground tabular-nums">
                      {mainEnabledCount}/{moduleTrees.length} {isAr ? 'أقسام' : 'tabs'}
                    </span>
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-border">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1 max-w-sm">
                <Search className="size-3.5 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder={isAr ? 'ابحث عن عضو بالاسم أو الدور...' : 'Search member by name, email, or role...'}
                  className="ps-8 h-9 text-xs rounded-xl"
                />
              </div>

              {selectedMember && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOnlyModified((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
                      onlyModified
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                        : 'border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {isAr ? 'التخصيصات فقط' : 'Customized Only'}
                  </button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={resetting || Object.keys(policy.users[selectedMember.id] || {}).length === 0}
                    onClick={() => void handleReset('user')}
                    className="h-7 text-[11px] gap-1"
                  >
                    <RotateCcw className="size-3" />
                    <span>{isAr ? 'استعادة لصلاحيات الدور' : 'Clear Member Overrides'}</span>
                  </Button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
              {filteredUsers.map((u) => {
                const isSelected = u.id === selectedUserId;
                const overrideCount = Object.keys(policy.users[u.id] || {}).length;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSelectedUserId(u.id)}
                    className={`flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-start transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#1D61E7] bg-[#1D61E7]/10 dark:border-primary dark:bg-primary/15 shadow-xs'
                        : 'border-border bg-background hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {u.avatar_url ? (
                        <img
                          src={u.avatar_url}
                          alt={u.name}
                          className="size-8 rounded-full object-cover shrink-0 border border-border"
                        />
                      ) : (
                        <div className="size-8 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          {getInitials(u.name)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{u.name}</p>
                        <p className="text-[10px] text-muted-foreground truncate">
                          {t(`role.${u.role}`) !== `role.${u.role}` ? t(`role.${u.role}`) : u.role}
                        </p>
                      </div>
                    </div>
                    {overrideCount > 0 && (
                      <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 text-[10px] shrink-0">
                        {overrideCount} {isAr ? 'مخصص' : 'custom'}
                      </Badge>
                    )}
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Search & Expand Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-md">
          <Search className="size-3.5 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2" />
          <Input
            value={featureSearch}
            onChange={(e) => setFeatureSearch(e.target.value)}
            placeholder={isAr ? 'ابحث عن أي تبويب رئيسي أو فرعي...' : 'Filter main tabs, sub-tabs, or capabilities...'}
            className="ps-8 h-9 text-xs rounded-xl"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => toggleExpandAll(true)}
            className="h-8 text-xs gap-1"
          >
            <ChevronsUpDown className="size-3.5" />
            <span>{isAr ? 'توسيع الكل' : 'Expand All'}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => toggleExpandAll(false)}
            className="h-8 text-xs gap-1"
          >
            <ChevronsDownUp className="size-3.5" />
            <span>{isAr ? 'طي الكل' : 'Collapse All'}</span>
          </Button>
        </div>
      </div>

      {/* Expandable Main Tabs -> Sub-Tabs Tree */}
      {mode === 'user' && !selectedMember ? (
        <Card className="border-dashed">
          <CardContent className="py-12 text-center text-xs text-muted-foreground">
            {isAr ? 'لا يوجد أعضاء مطابقون.' : 'No matching team members found.'}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredModules.map((rootNode) => {
            const rootItem = rootNode.item;
            const descendants = flattenTree(rootNode.children);
            const hasChildren = descendants.length > 0;
            const isExpanded = Boolean(expandedModules[rootItem.key] || featureSearch.trim().length > 0);

            const isRootOn =
              mode === 'role'
                ? isRoleEffective(selectedRole, rootItem.key)
                : Boolean(selectedMember && isUserEffective(selectedMember, rootItem.key));

            const enabledChildrenCount = descendants.filter((d) =>
              mode === 'role'
                ? isRoleEffective(selectedRole, d.item.key)
                : Boolean(selectedMember && isUserEffective(selectedMember, d.item.key))
            ).length;

            const userRootOverride =
              mode === 'user' && selectedMember
                ? getUserOverride(selectedMember.id, rootItem.key)
                : 'inherit';

            return (
              <Card key={rootItem.key} className="border-border overflow-hidden">
                {/* Main Tab Row */}
                <div
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:px-4 transition-colors ${
                    isRootOn ? 'bg-card' : 'bg-muted/25'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {hasChildren ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedModules((prev) => ({
                            ...prev,
                            [rootItem.key]: !isExpanded,
                          }))
                        }
                        className="mt-0.5 p-1 rounded-md hover:bg-muted text-muted-foreground cursor-pointer shrink-0"
                        title={isExpanded ? 'Collapse sub-tabs' : 'Expand sub-tabs'}
                      >
                        {isExpanded ? (
                          <ChevronDown className="size-4" />
                        ) : (
                          <ChevronRight className="size-4 rtl:rotate-180" />
                        )}
                      </button>
                    ) : (
                      <span className="w-6 shrink-0" />
                    )}

                    <div
                      className={`min-w-0 flex-1 ${hasChildren ? 'cursor-pointer' : ''}`}
                      onClick={() => {
                        if (hasChildren) {
                          setExpandedModules((prev) => ({
                            ...prev,
                            [rootItem.key]: !isExpanded,
                          }));
                        }
                      }}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-foreground">
                          {isAr ? rootItem.labelAr : rootItem.labelEn}
                        </span>
                        {hasChildren && (
                          <Badge variant="secondary" className="text-[10px] font-semibold px-1.5 py-0 tabular-nums">
                            {enabledChildrenCount}/{descendants.length} {isAr ? 'تبويب فرعي' : 'sub-tabs'}
                          </Badge>
                        )}
                        {mode === 'user' && userRootOverride !== 'inherit' && (
                          <Badge className="text-[10px] px-1.5 py-0 bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30">
                            {userRootOverride === 'allow'
                              ? isAr
                                ? 'مفتوح فردياً'
                                : 'Custom Allow'
                              : isAr
                                ? 'مغلق فردياً'
                                : 'Custom Deny'}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {isAr ? rootItem.descriptionAr : rootItem.descriptionEn}
                      </p>
                    </div>
                  </div>

                  {/* Main Tab Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 justify-end">
                    {mode === 'role' ? (
                      <>
                        {hasChildren && (
                          <div className="hidden md:flex items-center gap-1 mr-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setRoleBranchState(selectedRole, rootNode, true)}
                              className="h-7 px-2 text-[11px] text-emerald-700 dark:text-emerald-400"
                            >
                              {isAr ? 'فتح مع الفرعي' : 'All ON'}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setRoleBranchState(selectedRole, rootNode, false)}
                              className="h-7 px-2 text-[11px] text-muted-foreground"
                            >
                              {isAr ? 'إغلاق' : 'All OFF'}
                            </Button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleRoleFeature(selectedRole, rootItem.key, !isRootOn)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer ${
                            isRootOn
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20'
                              : 'bg-muted text-muted-foreground border-border hover:text-foreground'
                          }`}
                        >
                          <span
                            className={`size-2 rounded-full ${
                              isRootOn ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          <span>{isRootOn ? (isAr ? 'مفتوح' : 'Visible') : (isAr ? 'مغلق' : 'Hidden')}</span>
                        </button>
                      </>
                    ) : selectedMember ? (
                      <div className="flex items-center gap-2">
                        {hasChildren && (
                          <div className="hidden lg:flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setUserBranchOverride(selectedMember.id, rootNode, 'allow')}
                              className="h-7 px-2 text-[11px] text-emerald-700 dark:text-emerald-400"
                            >
                              {isAr ? 'فتح القسم بالكامل' : 'Unlock Branch'}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setUserBranchOverride(selectedMember.id, rootNode, 'inherit')}
                              className="h-7 px-2 text-[11px] text-muted-foreground"
                            >
                              {isAr ? 'وراثة' : 'Reset Branch'}
                            </Button>
                          </div>
                        )}
                        <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-[11px] font-semibold">
                          {(['inherit', 'allow', 'deny'] as const).map((choice) => {
                            const active = userRootOverride === choice;
                            return (
                              <button
                                key={choice}
                                type="button"
                                onClick={() => setUserFeatureOverride(selectedMember.id, rootItem.key, choice)}
                                className={`px-2 py-1 rounded-md transition-all cursor-pointer ${
                                  active
                                    ? choice === 'allow'
                                      ? 'bg-emerald-600 text-white shadow-2xs'
                                      : choice === 'deny'
                                        ? 'bg-rose-600 text-white shadow-2xs'
                                        : 'bg-background text-foreground shadow-2xs'
                                    : 'text-muted-foreground hover:text-foreground'
                                }`}
                              >
                                {choice === 'inherit'
                                  ? `${isAr ? 'الدور' : 'Inherit'} (${getRoleRaw(selectedMember.role, rootItem.key) ? 'ON' : 'OFF'})`
                                  : choice === 'allow'
                                    ? isAr
                                      ? 'فتح'
                                      : 'Unlock'
                                    : isAr
                                      ? 'إغلاق'
                                      : 'Close'}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Expanded Sub-Tabs & Nested Capabilities */}
                {hasChildren && isExpanded && (
                  <div className="border-t border-border divide-y divide-border/60 bg-muted/10">
                    {descendants.map(({ item, depth }) => {
                      const matchesSearch =
                        !featureSearch.trim() ||
                        item.labelEn.toLowerCase().includes(featureSearch.trim().toLowerCase()) ||
                        item.labelAr.toLowerCase().includes(featureSearch.trim().toLowerCase()) ||
                        item.key.toLowerCase().includes(featureSearch.trim().toLowerCase());

                      if (!matchesSearch) return null;

                      if (mode === 'user' && onlyModified && selectedMember) {
                        if (getUserOverride(selectedMember.id, item.key) === 'inherit') return null;
                      }

                      const rawRoleVal = mode === 'role' ? getRoleRaw(selectedRole, item.key) : false;
                      const blockedByParent =
                        mode === 'role'
                          ? isAnyAncestorBlockedForRole(selectedRole, item)
                          : Boolean(selectedMember && isAnyAncestorBlockedForUser(selectedMember, item));

                      const effectiveOn =
                        mode === 'role'
                          ? isRoleEffective(selectedRole, item.key)
                          : Boolean(selectedMember && isUserEffective(selectedMember, item.key));

                      const userOverride =
                        mode === 'user' && selectedMember
                          ? getUserOverride(selectedMember.id, item.key)
                          : 'inherit';

                      const indentPx = depth >= 2 ? 'ps-14' : 'ps-8 sm:ps-10';

                      return (
                        <div
                          key={item.key}
                          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-2.5 pe-4 ${indentPx} ${
                            blockedByParent ? 'opacity-65' : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-foreground">
                                {depth >= 2 ? '↳ ' : ''}{isAr ? item.labelAr : item.labelEn}
                              </span>
                              <Badge variant="outline" className="text-[9px] px-1.5 py-0 uppercase tracking-wider">
                                {item.level === 'action'
                                  ? isAr
                                    ? 'إجراء'
                                    : 'Action'
                                  : item.level === 'nested'
                                    ? isAr
                                      ? 'تبويب داخلي'
                                      : 'Nested Tab'
                                    : isAr
                                      ? 'تبويب فرعي'
                                      : 'Sub-Tab'}
                              </Badge>
                              {blockedByParent && (
                                <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-amber-400/50 text-amber-700 dark:text-amber-300">
                                  {isAr ? 'مقيد بالأب' : 'Parent Closed'}
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {isAr ? item.descriptionAr : item.descriptionEn}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 justify-end">
                            {mode === 'role' ? (
                              <button
                                type="button"
                                onClick={() => toggleRoleFeature(selectedRole, item.key, !rawRoleVal)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all cursor-pointer ${
                                  effectiveOn
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                    : rawRoleVal && blockedByParent
                                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                      : 'bg-background text-muted-foreground border-border'
                                }`}
                              >
                                <span
                                  className={`size-1.5 rounded-full ${
                                    effectiveOn
                                      ? 'bg-emerald-500'
                                      : rawRoleVal && blockedByParent
                                        ? 'bg-amber-500'
                                        : 'bg-slate-400'
                                  }`}
                                />
                                <span>
                                  {effectiveOn
                                    ? isAr
                                      ? 'مفتوح'
                                      : 'Visible'
                                    : rawRoleVal && blockedByParent
                                      ? isAr
                                        ? 'معلق (الأب مغلق)'
                                        : 'Saved ON'
                                      : isAr
                                        ? 'مغلق'
                                        : 'Hidden'}
                                </span>
                              </button>
                            ) : selectedMember ? (
                              <div className="inline-flex items-center rounded-lg border border-border bg-background p-0.5 text-[11px] font-semibold">
                                {(['inherit', 'allow', 'deny'] as const).map((choice) => {
                                  const active = userOverride === choice;
                                  return (
                                    <button
                                      key={choice}
                                      type="button"
                                      onClick={() => setUserFeatureOverride(selectedMember.id, item.key, choice)}
                                      className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                                        active
                                          ? choice === 'allow'
                                            ? 'bg-emerald-600 text-white'
                                            : choice === 'deny'
                                              ? 'bg-rose-600 text-white'
                                              : 'bg-muted text-foreground'
                                          : 'text-muted-foreground hover:text-foreground'
                                      }`}
                                    >
                                      {choice === 'inherit'
                                        ? `${isAr ? 'الدور' : 'Role'} (${getRoleRaw(selectedMember.role, item.key) ? 'ON' : 'OFF'})`
                                        : choice === 'allow'
                                          ? isAr
                                            ? 'فتح'
                                            : 'Unlock'
                                          : isAr
                                            ? 'إغلاق'
                                            : 'Close'}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Bottom Sticky Save Footer when unsaved changes exist */}
      {hasChanges && (
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-[#1D61E7]/30 bg-background/95 backdrop-blur shadow-lg">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Sparkles className="size-4 text-[#1D61E7]" />
            <span>
              {isAr
                ? 'لديك تغييرات صلاحيات بانتظار الحفظ'
                : 'You have unsaved feature access changes'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleDiscard} disabled={saving} className="h-8 text-xs">
              {isAr ? 'إلغاء' : 'Discard'}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSave()}
              disabled={saving}
              className="bg-[#1D61E7] hover:bg-[#1553c7] text-white h-8 text-xs gap-1.5"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
              <span>{isAr ? 'حفظ وتطبيق' : 'Save & Apply'}</span>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
