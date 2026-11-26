'use client';

import { useEffect, useMemo, useState } from 'react';
import { clientOnboardingApi, usersApi } from '@/lib/api';
import { SocialCredentialsAccessPolicy, User } from '@/types';
import { useLanguage } from '@/lib/i18n';
import Modal from '@/components/Modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Check,
  CheckCircle2,
  Loader2,
  Lock,
  Search,
  Shield,
  Users,
} from 'lucide-react';

const GRANTABLE_ROLE_KEYS = [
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

interface SocialCredentialsAccessPanelProps {
  onSaved?: (policy: SocialCredentialsAccessPolicy) => void;
  onCancel?: () => void;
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

/**
 * Owner-only panel to pick which roles and specific team members can view client FB/IG/TT passwords.
 */
export function SocialCredentialsAccessPanel({
  onSaved,
  onCancel,
}: SocialCredentialsAccessPanelProps) {
  const { t } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedOk, setSavedOk] = useState(false);

  const [policy, setPolicy] = useState<SocialCredentialsAccessPolicy>({
    allowed_roles: [],
    allowed_user_ids: [],
  });
  const [initialPolicy, setInitialPolicy] = useState<SocialCredentialsAccessPolicy>({
    allowed_roles: [],
    allowed_user_ids: [],
  });
  const [members, setMembers] = useState<User[]>([]);
  const [memberSearch, setMemberSearch] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        setErrorMsg('');
        const [accessRes, usersRes] = await Promise.all([
          clientOnboardingApi.getCredentialsAccess(),
          usersApi.list(),
        ]);
        if (!active) return;

        const loadedPolicy: SocialCredentialsAccessPolicy = {
          allowed_roles: accessRes.policy?.allowed_roles || [],
          allowed_user_ids: accessRes.policy?.allowed_user_ids || [],
        };
        setPolicy(loadedPolicy);
        setInitialPolicy(loadedPolicy);
        setMembers(
          (usersRes.users || []).filter(
            (u) => u.role !== 'client' && u.role !== 'owner'
          )
        );
      } catch (err: unknown) {
        if (active) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Failed to load access permissions'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  const toggleRole = (roleKey: string) => {
    setSavedOk(false);
    setPolicy((prev) => {
      const exists = prev.allowed_roles.includes(roleKey);
      return {
        ...prev,
        allowed_roles: exists
          ? prev.allowed_roles.filter((r) => r !== roleKey)
          : [...prev.allowed_roles, roleKey],
      };
    });
  };

  const toggleUser = (userId: string) => {
    setSavedOk(false);
    setPolicy((prev) => {
      const exists = prev.allowed_user_ids.includes(userId);
      return {
        ...prev,
        allowed_user_ids: exists
          ? prev.allowed_user_ids.filter((id) => id !== userId)
          : [...prev.allowed_user_ids, userId],
      };
    });
  };

  const isDirty = useMemo(() => {
    const aRoles = [...policy.allowed_roles].sort().join(',');
    const bRoles = [...initialPolicy.allowed_roles].sort().join(',');
    const aUsers = [...policy.allowed_user_ids].sort().join(',');
    const bUsers = [...initialPolicy.allowed_user_ids].sort().join(',');
    return aRoles !== bRoles || aUsers !== bUsers;
  }, [policy, initialPolicy]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
    );
  }, [members, memberSearch]);

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg('');
    setSavedOk(false);
    try {
      const res = await clientOnboardingApi.updateCredentialsAccess(policy);
      setPolicy(res.policy);
      setInitialPolicy(res.policy);
      setSavedOk(true);
      onSaved?.(res.policy);
      setTimeout(() => setSavedOk(false), 2500);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save access permissions'
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-6 animate-spin text-indigo-600" />
      </div>
    );
  }

  return (
    <div className="space-y-5 text-start">
      {errorMsg && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-xs px-3 py-2.5 rounded-lg font-medium">
          {errorMsg}
        </div>
      )}

      {savedOk && (
        <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-xs px-3 py-2.5 rounded-lg font-semibold">
          <CheckCircle2 className="size-4 shrink-0" />
          {t('onboarding.credentialsAccess.saved')}
        </div>
      )}

      {/* Owner Always Allowed Notice */}
      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50">
        <div className="flex items-center gap-2 text-xs font-semibold text-indigo-900 dark:text-indigo-200">
          <Lock className="size-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span>{t('onboarding.credentialsAccess.ownerNotice')}</span>
        </div>
        <Badge className="bg-indigo-600 text-white text-[10px]">
          {t('role.owner')}
        </Badge>
      </div>

      {/* Role-based selection */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
            <Shield className="size-3.5 text-indigo-500" />
            <span>{t('onboarding.credentialsAccess.allowedRoles')}</span>
          </div>
          <span className="text-[11px] text-muted-foreground">
            {policy.allowed_roles.length} {t('onboarding.credentialsAccess.selected')}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
          {GRANTABLE_ROLE_KEYS.map((roleKey) => {
            const checked = policy.allowed_roles.includes(roleKey);
            return (
              <button
                key={roleKey}
                type="button"
                onClick={() => toggleRole(roleKey)}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition-all text-start ${
                  checked
                    ? 'border-indigo-600 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                }`}
              >
                <span className="truncate">{t(`role.${roleKey}`)}</span>
                <span
                  className={`size-4 rounded flex items-center justify-center shrink-0 border ${
                    checked
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {checked && <Check className="size-3" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Individual user selection */}
      <div className="space-y-2.5 pt-2 border-t border-border/60">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
            <Users className="size-3.5 text-indigo-500" />
            <span>{t('onboarding.credentialsAccess.allowedMembers')}</span>
          </div>
          <span className="text-[11px] text-muted-foreground">
            {policy.allowed_user_ids.length} {t('onboarding.credentialsAccess.selected')}
          </span>
        </div>

        <div className="relative">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 rtl:left-auto rtl:right-3" />
          <Input
            type="text"
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder={t('onboarding.credentialsAccess.searchMembers')}
            className="pl-8 rtl:pl-3 rtl:pr-8 h-9 text-xs rounded-xl"
          />
        </div>

        <div className="max-h-60 overflow-y-auto divide-y divide-border/50 border border-border rounded-xl bg-background">
          {filteredMembers.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              {t('team.noMembers')}
            </div>
          ) : (
            filteredMembers.map((member) => {
              const allowedViaRole = policy.allowed_roles.includes(member.role);
              const allowedDirect = policy.allowed_user_ids.includes(member.id);
              const isChecked = allowedViaRole || allowedDirect;

              return (
                <button
                  key={member.id}
                  type="button"
                  disabled={allowedViaRole}
                  onClick={() => toggleUser(member.id)}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-start transition-colors ${
                    allowedViaRole
                      ? 'bg-indigo-50/40 dark:bg-indigo-950/20 cursor-default'
                      : 'hover:bg-muted/40 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="size-7 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                      {getInitials(member.name)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground truncate">
                        {member.name}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {t(`role.${member.role}`)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {allowedViaRole && (
                      <Badge
                        variant="outline"
                        className="text-[10px] border-indigo-200 text-indigo-700 dark:border-indigo-800 dark:text-indigo-300"
                      >
                        {t('onboarding.credentialsAccess.viaRole')}
                      </Badge>
                    )}
                    <span
                      className={`size-4 rounded flex items-center justify-center border ${
                        isChecked
                          ? allowedViaRole
                            ? 'bg-indigo-400 border-indigo-400 text-white'
                            : 'bg-indigo-600 border-indigo-600 text-white'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {isChecked && <Check className="size-3" />}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/60">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onCancel}
            disabled={saving}
            className="text-xs"
          >
            {t('common.cancel')}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          onClick={handleSave}
          disabled={saving || !isDirty}
          className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
        >
          {saving ? (
            <>
              <Loader2 className="size-3.5 animate-spin mr-1.5 rtl:ml-1.5 rtl:mr-0" />
              {t('onboarding.saving')}
            </>
          ) : (
            t('onboarding.credentialsAccess.save')
          )}
        </Button>
      </div>
    </div>
  );
}

interface SocialCredentialsAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (policy: SocialCredentialsAccessPolicy) => void;
}

/**
 * Modal wrapper around SocialCredentialsAccessPanel for inline management from Client Brief.
 */
export function SocialCredentialsAccessModal({
  isOpen,
  onClose,
  onSaved,
}: SocialCredentialsAccessModalProps) {
  const { t } = useLanguage();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('onboarding.credentialsAccess.title')}
      maxWidth={680}
    >
      <p className="text-xs text-muted-foreground mb-4 text-start">
        {t('onboarding.credentialsAccess.subtitle')}
      </p>
      <SocialCredentialsAccessPanel
        onCancel={onClose}
        onSaved={(updatedPolicy) => {
          onSaved?.(updatedPolicy);
        }}
      />
    </Modal>
  );
}
