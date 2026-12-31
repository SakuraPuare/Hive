import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useTranslations } from 'next-intl';
import { portalLogin } from '@/lib/portal-auth';
import { getErrorMessage } from '@/lib/i18n';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { ArrowRight, Activity, BookOpen } from 'lucide-react';
import { HiveMark } from '@/components/layout/HiveMark';
import { PageTitle } from '@/components/layout/PageTitle';

export default function PortalLoginPage() {
  const t = useTranslations('portal');
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [loading, setLoading] = useState(false);

  return (
    <div className="flex min-h-screen bg-background">
      <PageTitle title={t('customerLogin')} />
      <a
        href="#login-form"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-md-primary focus:px-4 focus:py-2 focus:text-md-on-primary"
      >
        {t('skipToContent')}
      </a>
      {/* Left panel — branding, M3 primary-container surface */}
      <div className="hidden lg:flex lg:w-1/2 bg-md-primary-container relative overflow-hidden">
        {/* Subtle dot pattern using on-primary-container at low opacity */}
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'radial-gradient(circle, hsl(var(--md-on-primary-container)) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
          }}
        />
        {/* Soft radial highlight bottom-right */}
        <div className="absolute bottom-0 right-0 w-96 h-96 rounded-full bg-md-primary/20 blur-3xl" />

        <div className="relative z-10 flex flex-col justify-center px-12 xl:px-20">
          {/* Brand mark */}
          <div
            className="flex items-center gap-3 mb-10 animate-slide-up"
            style={{ animationDelay: '0ms' }}
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-md-primary elevation-1">
              <HiveMark className="h-6 w-6 text-md-on-primary" />
            </div>
            <span className="font-display text-2xl font-600 text-md-on-primary-container tracking-tight">
              {t('brand')}
            </span>
          </div>

          {/* Hero copy — decorative, not a page heading */}
          <p
            aria-hidden="true"
            className="font-display text-4xl font-700 text-md-on-primary-container leading-tight mb-4 animate-slide-up"
            style={{ animationDelay: '60ms' }}
          >
            {t('heroTitle') || 'Secure. Fast.\nUnlimited.'}
          </p>
          <p
            className="text-base leading-relaxed text-md-on-primary-container/70 max-w-sm animate-slide-up"
            style={{ animationDelay: '120ms' }}
          >
            {t('heroDesc') || 'Premium proxy service with global coverage and blazing fast connections.'}
          </p>

          {/* Decorative divider */}
          <div
            className="mt-12 flex items-center gap-3 animate-slide-up"
            style={{ animationDelay: '180ms' }}
          >
            <div className="h-px flex-1 bg-md-on-primary-container/20" />
            <span className="text-xs font-500 text-md-on-primary-container/50 uppercase tracking-widest">
              Hive
            </span>
            <div className="h-px flex-1 bg-md-on-primary-container/20" />
          </div>
        </div>
      </div>

      {/* Right panel — form */}
      <main id="login-form" className="flex w-full lg:w-1/2 items-center justify-center p-6 bg-background">
        <div className="w-full max-w-[400px]">
          {/* Mobile logo */}
          <div
            className="flex items-center gap-2.5 mb-10 lg:hidden animate-slide-up"
            style={{ animationDelay: '0ms' }}
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-md-primary elevation-1">
              <HiveMark className="h-5 w-5 text-md-on-primary" />
            </div>
            <span className="font-display text-xl font-600 tracking-tight text-foreground">
              {t('brand')}
            </span>
          </div>

          {/* Heading block */}
          <div
            className="mb-8 animate-slide-up"
            style={{ animationDelay: '40ms' }}
          >
            <h1 className="font-display text-2xl font-700 tracking-tight text-foreground">
              {t('customerLogin')}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {t('noAccount')}{' '}
              <Link
                href="/portal/register"
                className="font-500 text-md-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary rounded-sm"
              >
                {t('goRegister')}
              </Link>
            </p>
          </div>

          {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- static-export SPA against a Go API; server actions are not available */}
          <form
            noValidate
            aria-busy={loading}
            aria-label={t('customerLogin')}
            onSubmit={async (e) => {
              e.preventDefault();
              const emailEmpty = !email.trim();
              const passwordEmpty = !password.trim();
              if (emailEmpty) setEmailTouched(true);
              if (passwordEmpty) setPasswordTouched(true);
              if (emailEmpty || passwordEmpty) {
                setError(t('loginFieldsRequired'));
                return;
              }
              setLoading(true);
              setError('');
              try {
                await portalLogin(email, password);
                // Consume returnUrl set by portal auth guard, guard against open redirect
                const raw = router.query.returnUrl;
                const returnUrl = typeof raw === 'string' ? decodeURIComponent(raw) : '';
                const isSafe =
                  returnUrl.startsWith('/') &&
                  !returnUrl.startsWith('//') &&
                  !returnUrl.startsWith('/\\');
                router.replace(isSafe ? returnUrl : '/portal/dashboard');
              } catch (e) {
                setError(getErrorMessage(e, t('loginFailed')));
              } finally {
                setLoading(false);
              }
            }}
          >
            <div className="space-y-5">
              {/* Email field */}
              <div
                className="space-y-2 animate-slide-up"
                style={{ animationDelay: '80ms' }}
              >
                <Label htmlFor="email" className="text-sm font-500 text-foreground">
                  {t('email')}
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => setEmailTouched(true)}
                  autoComplete="email"
                  autoFocus
                  required
                  disabled={loading}
                  aria-invalid={emailTouched && !email.trim() ? true : undefined}
                  aria-describedby={error ? 'login-error' : undefined}
                />
              </div>

              {/* Password field */}
              <div
                className="space-y-2 animate-slide-up"
                style={{ animationDelay: '120ms' }}
              >
                <div className="flex items-center justify-between">
                  <Label htmlFor="password" className="text-sm font-500 text-foreground">
                    {t('password')}
                  </Label>
                  <Link
                    href="/portal/forgot-password"
                    className="-mx-2 -my-1.5 inline-flex items-center px-2 py-1.5 text-xs font-500 text-md-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary rounded-lg"
                  >
                    {t('forgotPassword')}
                  </Link>
                </div>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onBlur={() => setPasswordTouched(true)}
                  autoComplete="current-password"
                  required
                  disabled={loading}
                  passwordToggleLabel={t('togglePassword')}
                  aria-invalid={passwordTouched && !password.trim() ? true : undefined}
                  aria-describedby={error ? 'login-error' : undefined}
                />
              </div>

              {/* Error banner */}
              {error && (
                <div
                  id="login-error"
                  role="alert"
                  aria-live="assertive"
                  aria-atomic="true"
                  className="flex items-start gap-3 rounded-xl bg-md-error-container px-4 py-3 text-sm text-md-on-error-container"
                >
                  <span className="mt-0.5 size-1.5 shrink-0 rounded-full bg-md-error" aria-hidden="true" />
                  {error}
                </div>
              )}

              {/* Submit */}
              <div
                className="animate-slide-up"
                style={{ animationDelay: '160ms' }}
              >
                <Button
                  type="submit"
                  size="lg"
                  loading={loading}
                  aria-label={loading ? t('loggingIn') : undefined}
                  className="w-full"
                >
                  {loading ? (
                    t('loggingIn')
                  ) : (
                    <>
                      {t('login')}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>

          <div
            className="mt-6 flex flex-wrap items-center justify-center gap-1 animate-slide-up"
            style={{ animationDelay: '200ms' }}
          >
            <Link
              href="/docs"
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-500 text-md-on-surface-variant transition-colors hover:text-md-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary"
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              {t('docsLink')}
            </Link>
            <Link
              href="/status"
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-500 text-md-on-surface-variant transition-colors hover:text-md-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-md-primary"
            >
              <Activity className="h-4 w-4" aria-hidden="true" />
              {t('statusLink')}
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
