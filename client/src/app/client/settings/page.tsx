'use client';

import { useEffect, useState } from 'react';
import { request, usersApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Client } from '@/types';
import { useLanguage } from '@/lib/i18n';
import { Loader2, Settings, ShieldAlert, Globe, ShieldCheck, CheckCircle2 } from 'lucide-react';

interface PortalData {
  client: Client;
}

export default function ClientPortalSettingsPage() {
  const { t, locale } = useLanguage();
  const { user, setUser } = useAuth();
  const [client, setClient] = useState<Client | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Security Credentials state
  const [securityEmail, setSecurityEmail] = useState(user?.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [securitySaving, setSecuritySaving] = useState(false);
  const [securitySuccess, setSecuritySuccess] = useState(false);
  const [securityError, setSecurityError] = useState('');

  useEffect(() => {
    if (user) {
      setSecurityEmail(user.email || '');
    }
  }, [user]);

  useEffect(() => {
    request<PortalData>('/clients/portal/data')
      .then((res: PortalData) => setClient(res.client))
      .catch((err: any) => setError(err.message || 'Failed to load brand settings'))
      .finally(() => setLoading(false));
  }, []);

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityError('');
    setSecuritySuccess(false);

    const emailChanged = securityEmail.trim().toLowerCase() !== (user?.email || '').toLowerCase();
    const passwordChanged = Boolean(newPassword);

    if (!emailChanged && !passwordChanged) {
      setSecurityError(t('settings.noSecurityChanges') || 'No changes made to credentials');
      return;
    }

    if (passwordChanged) {
      if (newPassword.length < 6) {
        setSecurityError(t('settings.passwordTooShort') || 'Password must be at least 6 characters');
        return;
      }
      if (newPassword !== confirmPassword) {
        setSecurityError(t('settings.passwordsDoNotMatch') || 'New password and confirmation do not match');
        return;
      }
    }

    setSecuritySaving(true);
    try {
      const response = await usersApi.updateProfile({
        email: emailChanged ? securityEmail.trim() : undefined,
        password: passwordChanged ? newPassword : undefined,
        currentPassword: currentPassword.trim() || undefined,
      });
      setUser(response.user);
      setSecuritySuccess(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setSecuritySuccess(false), 4000);
    } catch (err: any) {
      setSecurityError(err.message || 'Failed to update credentials');
    } finally {
      setSecuritySaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center py-20">
        <Loader2 className="size-5 animate-spin text-[#1D61E7]" />
      </div>
    );
  }

  if (error || !client) {
    return (
      <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs font-medium px-4 py-3 rounded-[12px] max-w-md mx-auto">
        {error || t('portal.noContent')}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 text-foreground text-start font-sans max-w-4xl" dir={locale === 'ar' ? 'rtl' : 'ltr'}>

      {/* Header */}
      <div className="border-b border-border pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('portal.brandSettings')}</h1>
        <p className="text-sm text-muted-foreground mt-1 text-start">{t('portal.brandSettingsDesc')}</p>
      </div>

      {/* Security Credentials Change Panel */}
      <div className="border border-border bg-card p-6 flex flex-col gap-5 rounded-[14px] shadow-[0_1px_3px_rgba(15,23,42,0.03)] text-start">
        <div className="border-b border-border pb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-[#1D61E7]" />
            <span className="text-sm font-semibold text-foreground">{t('settings.security')}</span>
          </div>
          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
            {locale === 'ar' ? 'حساب موثق' : 'Portal Verified'}
          </span>
        </div>

        <form onSubmit={handleSaveCredentials} className="flex flex-col gap-4">
          {securitySuccess && (
            <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50 px-3 py-2.5 rounded-[10px] text-xs font-semibold">
              <CheckCircle2 className="size-4 shrink-0" />
              {t('settings.credentialsUpdated')}
            </div>
          )}
          {securityError && (
            <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 text-rose-700 dark:text-rose-300 text-xs px-3 py-2.5 rounded-[10px] font-semibold">
              {securityError}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="client-security-email" className="text-xs font-semibold text-foreground">
              {t('settings.emailAddress')}
            </label>
            <input
              id="client-security-email"
              type="email"
              value={securityEmail}
              onChange={e => setSecurityEmail(e.target.value)}
              required
              disabled={securitySaving}
              className="w-full text-foreground font-medium text-sm bg-muted/40 border border-border h-10 px-3 rounded-[10px] focus:outline-none focus:border-[#1D61E7]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="client-current-password" className="text-xs font-semibold text-foreground">
              {t('settings.currentPassword')}
            </label>
            <input
              id="client-current-password"
              type="password"
              placeholder={t('settings.currentPasswordPlaceholder')}
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              disabled={securitySaving}
              className="w-full text-foreground font-medium text-sm bg-muted/40 border border-border h-10 px-3 rounded-[10px] focus:outline-none focus:border-[#1D61E7]"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="client-new-password" className="text-xs font-semibold text-foreground">
                {t('settings.newPassword')}
              </label>
              <input
                id="client-new-password"
                type="password"
                placeholder={t('settings.confirmPasswordPlaceholder')}
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                disabled={securitySaving}
                className="w-full text-foreground font-medium text-sm bg-muted/40 border border-border h-10 px-3 rounded-[10px] focus:outline-none focus:border-[#1D61E7]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="client-confirm-password" className="text-xs font-semibold text-foreground">
                {t('settings.confirmPassword')}
              </label>
              <input
                id="client-confirm-password"
                type="password"
                placeholder={t('settings.confirmPasswordPlaceholder')}
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                disabled={securitySaving}
                className="w-full text-foreground font-medium text-sm bg-muted/40 border border-border h-10 px-3 rounded-[10px] focus:outline-none focus:border-[#1D61E7]"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={securitySaving}
              className="bg-[#1D61E7] hover:bg-[#1553C7] text-white text-xs font-semibold h-10 px-5 rounded-[10px] flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              {securitySaving ? (
                <><Loader2 className="size-3.5 animate-spin" /> {t('settings.saving')}</>
              ) : (
                t('settings.saveCredentials')
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Brand Profile Details Panel */}
      <div className="border border-border bg-card p-6 flex flex-col gap-5 rounded-[14px] shadow-[0_1px_3px_rgba(15,23,42,0.03)] text-start">
        <div className="border-b border-border pb-3 flex items-center gap-2">
          <Settings className="size-4 text-[#1D61E7]" />
          <span className="text-sm font-semibold text-foreground">{t('portal.brandProfile')}</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">{locale === 'ar' ? 'اسم العلامة التجارية' : 'Brand Name'}</span>
            <p className="text-foreground font-semibold text-sm bg-muted/40 border border-border h-10 px-3 flex items-center rounded-[10px]">{client.name}</p>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">{locale === 'ar' ? 'اسم الشركة' : 'Company Name'}</span>
            <p className="text-foreground font-medium text-sm bg-muted/40 border border-border h-10 px-3 flex items-center rounded-[10px]">{client.company || t('common.noData')}</p>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">{locale === 'ar' ? 'البريد الإلكتروني للاتصال' : 'Contact Email'}</span>
            <p className="text-foreground font-medium text-sm bg-muted/40 border border-border h-10 px-3 flex items-center rounded-[10px]">{client.email || t('common.noData')}</p>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">{locale === 'ar' ? 'رقم الهاتف' : 'Phone Number'}</span>
            <p className="text-foreground font-medium text-sm bg-muted/40 border border-border h-10 px-3 flex items-center rounded-[10px] tabular-nums">{client.phone || t('common.noData')}</p>
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <span className="text-xs font-medium text-muted-foreground">{locale === 'ar' ? 'عنوان العلامة التجارية' : 'Brand Address'}</span>
            <div className="text-foreground font-medium text-sm leading-relaxed bg-muted/40 border border-border p-3 min-h-[60px] whitespace-pre-line rounded-[10px]">
              {client.address || t('common.noData')}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">{locale === 'ar' ? 'تاريخ بدء العقد' : 'Contract Start Date'}</span>
            <p className="text-foreground font-medium text-sm bg-muted/40 border border-border h-10 px-3 flex items-center rounded-[10px] tabular-nums">
              {client.start_date ? new Date(client.start_date).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'medium' }) : t('common.noData')}
            </p>
          </div>

          {client.content_plan_link && (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">{locale === 'ar' ? 'رابط ملفات العلامة التجارية' : 'Brand Assets Link'}</span>
              <div className="flex bg-muted/40 border border-border h-10 items-center justify-between px-3 rounded-[10px]">
                <span className="truncate text-foreground text-sm max-w-[200px] font-medium">{client.content_plan_link}</span>
                <a
                  href={client.content_plan_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-[#1D61E7] hover:underline flex items-center gap-1 transition-colors"
                >
                  {locale === 'ar' ? 'فتح' : 'Open'} <Globe className="size-3" />
                </a>
              </div>
            </div>
          )}

          {client.other_deliverables && (
            <div className="space-y-1.5 md:col-span-2">
              <span className="text-xs font-medium text-muted-foreground">{locale === 'ar' ? 'مخطط التسليمات المخصصة' : 'Custom Deliverables Outline'}</span>
              <p className="text-foreground font-medium text-sm leading-relaxed bg-muted/40 border border-border p-3 rounded-[10px]">
                {client.other_deliverables}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Info Alert Box */}
      <div className="border border-[#1D61E7]/25 bg-[#1D61E7]/5 dark:bg-[#1D61E7]/10 p-4 flex gap-3 rounded-[14px] text-[#1D61E7] dark:text-[#60a5fa] text-xs font-medium items-center text-start">
        <ShieldAlert className="size-4 shrink-0" />
        <span>{locale === 'ar' ? 'لتحديث أي من تفاصيل هذا الملف أو التسليمات، يرجى التواصل مع مدير حسابك المخصص أو منسق المشروع.' : 'To update any of these profile details or deliverables, please get in touch with your Account Manager or Project Coordinator.'}</span>
      </div>

    </div>
  );
}
