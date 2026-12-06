'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldAlert, ArrowRight, LogOut, Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { useFeatureAccess } from '@/lib/featureAccess';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export default function FeatureGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const { locale } = useLanguage();
  const { featuresReady, canAccessRoute, getFirstAllowedRoute } = useFeatureAccess();
  const isAr = locale === 'ar';

  if (!user) return null;
  if (user.role === 'owner') return <>{children}</>;

  if (!featuresReady) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="size-7 animate-spin text-primary" />
      </div>
    );
  }

  if (!canAccessRoute(pathname)) {
    const fallbackRoute = getFirstAllowedRoute();

    return (
      <div className="page-container flex items-center justify-center min-h-[65vh]">
        <Card className="max-w-md w-full border-rose-500/20 bg-card text-center p-6 rounded-2xl shadow-lg">
          <CardContent className="flex flex-col items-center gap-4 pt-4">
            <div className="size-14 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <ShieldAlert className="size-7" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-foreground">
                {fallbackRoute
                  ? isAr
                    ? 'تم إغلاق هذه الميزة من قبل الإدارة'
                    : 'Feature Disabled by Administrator'
                  : isAr
                    ? 'لا توجد أقسام مفعلة لحسابك'
                    : 'No Workspace Modules Enabled'}
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {fallbackRoute
                  ? isAr
                    ? 'تم إخفاء هذه الصفحة أو إغلاق صلاحيتها لحسابك من لوحة التحكم. تواصل مع المالك إذا كنت بحاجة إلى فتحها.'
                    : 'This workspace or tab has been closed for your account in Feature Access Control. Contact the Owner if you need access.'
                  : isAr
                    ? 'لا توجد أي تبويبات مفعلة لحسابك حالياً. يرجى التواصل مع مدير النظام لتفعيل الصلاحيات.'
                    : 'No CRM modules are currently unlocked for your account. Please contact your Administrator.'}
              </p>
            </div>
            <div className="flex items-center gap-2 pt-2">
              {fallbackRoute ? (
                <Link href={fallbackRoute}>
                  <Button className="gap-1.5 text-xs font-semibold">
                    <span>{isAr ? 'الانتقال إلى مساحة العمل المتاحة' : 'Go to Available Workspace'}</span>
                    <ArrowRight className="size-3.5" />
                  </Button>
                </Link>
              ) : (
                <Button variant="destructive" onClick={logout} className="gap-1.5 text-xs font-semibold">
                  <LogOut className="size-3.5" />
                  <span>{isAr ? 'تسجيل الخروج' : 'Sign Out'}</span>
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
