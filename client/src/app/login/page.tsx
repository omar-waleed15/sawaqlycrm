'use client';

import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { Eye, EyeOff, Globe, Loader2, Lock, Mail, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useLanguage } from '@/lib/i18n';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mounted, setMounted] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const { login } = useAuth();
  const { t, locale, setLocale } = useLanguage();
  const router = useRouter();

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await login(email, password);
      router.replace('/');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Login failed. Please check your credentials.';
      setError(msg);
      // Retain email, focus password field so user can re-enter easily
      setTimeout(() => {
        passwordRef.current?.focus();
        passwordRef.current?.select();
      }, 50);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="relative flex min-h-screen flex-col bg-[#f8f9fc] dark:bg-[#0b0f19] text-[#0F172A] dark:text-slate-100 select-none font-sans"
      style={{
        backgroundImage: 'radial-gradient(rgba(15, 23, 42, 0.08) 1px, transparent 1px)',
        backgroundSize: '24px 24px',
      }}
      dir={mounted && locale === 'ar' ? 'rtl' : 'ltr'}
      suppressHydrationWarning
    >
      {/* Top Utility Bar */}
      <div className="w-full px-6 py-5 flex items-center justify-end gap-2.5 z-10">
        <button
          type="button"
          onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border bg-white dark:bg-slate-900 text-muted-foreground hover:text-foreground text-xs font-medium shadow-2xs transition-colors cursor-pointer"
        >
          <Globe className="size-3.5" />
          <span>{mounted ? (locale === 'en' ? 'EN / AR' : 'AR / EN') : 'EN / AR'}</span>
        </button>
        <Link
          href="/client/login"
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border bg-white dark:bg-slate-900 text-muted-foreground hover:text-foreground text-xs font-medium shadow-2xs transition-colors"
        >
          <span>{mounted && locale === 'ar' ? 'بوابة العميل' : 'Client Portal'}</span>
          <ArrowRight className="size-3.5 rtl:rotate-180" />
        </Link>
      </div>

      {/* Centered Auth Card */}
      <div className="flex-1 flex items-center justify-center px-4 pb-12">
        <div
          className="w-full max-w-[410px] border border-[#e4e7f0] dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-[0_12px_32px_rgba(15,23,42,0.05),0_1px_3px_rgba(15,23,42,0.03)] rounded-[16px] flex flex-col gap-6"
          suppressHydrationWarning
        >
          <div className="flex flex-col items-center text-center gap-2.5">
            <div className="size-16 flex items-center justify-center overflow-hidden shrink-0">
              <img src="/logo.png" alt="Sawaqly Marketing Agency" className="size-full object-contain" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-wider uppercase text-[#0F172A] dark:text-slate-100">SAWAQLY</h2>
              <p className="text-[10.5px] text-[#1D61E7] dark:text-blue-400 uppercase tracking-widest font-extrabold font-mono mt-0.5">
                Marketing Agency
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 border border-border text-[10px] font-bold uppercase tracking-widest text-slate-600 dark:text-slate-300 font-mono">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              Agency Team Dashboard
            </span>
          </div>

          {error && (
            <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-medium px-3.5 py-2.5 rounded-lg text-center">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4 text-start" suppressHydrationWarning>
            <div className="flex flex-col gap-1.5" suppressHydrationWarning>
              <label htmlFor="email" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground font-mono" suppressHydrationWarning>
                {mounted ? t('login.emailAddress') : 'Email Address'}
              </label>
              <div className="relative">
                <Mail className="size-4 text-muted-foreground/70 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="email"
                  type="email"
                  placeholder={mounted ? t('login.emailPlaceholder') : 'name@company.com'}
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  suppressHydrationWarning
                  className="w-full bg-[#f8f9fc] dark:bg-slate-800 border border-border text-foreground placeholder:text-muted-foreground/60 focus:bg-white dark:focus:bg-slate-900 focus:border-[#1D61E7] focus:ring-3 focus:ring-[#1D61E7]/15 outline-none text-sm h-10 ps-9 pe-3 transition-all rounded-[10px]"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5" suppressHydrationWarning>
              <label htmlFor="password" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground font-mono" suppressHydrationWarning>
                {mounted ? t('login.password') : 'Password'}
              </label>
              <div className="relative">
                <Lock className="size-4 text-muted-foreground/70 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="password"
                  ref={passwordRef}
                  type={showPassword ? 'text' : 'password'}
                  placeholder={mounted ? t('login.passwordPlaceholder') : '••••••••'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  suppressHydrationWarning
                  className="w-full bg-[#f8f9fc] dark:bg-slate-800 border border-border text-foreground placeholder:text-muted-foreground/60 focus:bg-white dark:focus:bg-slate-900 focus:border-[#1D61E7] focus:ring-3 focus:ring-[#1D61E7]/15 outline-none text-sm h-10 ps-9 pe-10 transition-all rounded-[10px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              suppressHydrationWarning
              className="w-full h-10 bg-[#1D61E7] hover:bg-[#1553c7] text-white font-semibold text-sm mt-2 transition-colors flex items-center justify-center gap-2 rounded-[10px] shadow-xs cursor-pointer disabled:opacity-60"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>{mounted ? t('login.signingIn') : 'Signing In...'}</span>
                </>
              ) : (
                <>
                  <span>{mounted ? t('login.signIn') : 'Sign In to Workspace'}</span>
                  <ArrowRight className="size-4 rtl:rotate-180" />
                </>
              )}
            </button>
          </form>

          <div className="pt-4 border-t border-border/70 text-center space-y-1.5">
            <p className="text-[11.5px] text-muted-foreground">
              {mounted && locale === 'ar' ? 'مساحة عمل الوكالة الداخلية · القاهرة' : 'Internal agency workspace · Cairo GMT+2'}
            </p>
            <p className="text-xs text-muted-foreground">
              {mounted && locale === 'ar' ? 'عميل حالي؟' : 'Retainer client?'}{' '}
              <Link href="/client/login" className="text-[#1D61E7] font-semibold hover:underline">
                {mounted && locale === 'ar' ? 'دخول بوابة العميل ←' : 'Client Portal Login →'}
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
