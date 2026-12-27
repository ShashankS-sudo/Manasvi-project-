import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { InlineBanner, inputCls } from './UiPrimitives.tsx';

const HERO_IMAGE = '/src/assets/images/hospital_atrium_login_1798377923801.jpg';

export function LoginPage() {
  const { loginWithGoogle, loginWithPassword, registerWithPassword, hasExistingUsers } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>(hasExistingUsers ? 'login' : 'register');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid hospital email address.');
      return;
    }
    if (password.length < (mode === 'register' ? 8 : 1)) {
      setError(
        mode === 'register'
          ? 'Password must be at least 8 characters long.'
          : 'Please enter your password.',
      );
      return;
    }
    if (mode === 'register' && fullName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await loginWithPassword(email.trim(), password);
      } else {
        await registerWithPassword(fullName.trim(), email.trim(), password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in could not be completed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FA] grid lg:grid-cols-12 items-stretch">
      {/* Left architectural brand panel */}
      <div className="hidden lg:flex lg:col-span-6 relative overflow-hidden bg-[#0F2942]">
        {!imgFailed ? (
          <img
            src={HERO_IMAGE}
            alt="Meridian Care modern hospital atrium"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center opacity-90"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#091A2B] via-[#0F2942] to-[#0F766E]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#091A2B]/90 via-[#091A2B]/40 to-[#091A2B]/20" />
        <div className="absolute inset-0 flex flex-col justify-between p-12 text-white">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#0D9488] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <span className="text-lg font-semibold tracking-tight font-[var(--font-display)]">
              Meridian Care
            </span>
          </div>

          <div className="max-w-md">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight text-balance">
              Smart Hospital Resource Operations &amp; Forecasting
            </h1>
            <p className="mt-4 text-sm text-slate-200 leading-relaxed">
              Coordinate inpatient capacity, clinical staffing, medical equipment, and critical
              inventory with transparent time-series forecasting and administrator-approved
              allocation workflows.
            </p>
            <div className="mt-8 pt-6 border-t border-white/15 flex items-center gap-6 text-xs text-slate-300">
              <span>Role-Based Access</span>
              <span aria-hidden="true">·</span>
              <span>PostgreSQL Storage</span>
              <span aria-hidden="true">·</span>
              <span>Holt-OLS Forecasting</span>
            </div>
          </div>
        </div>
      </div>

      {/* Right authentication panel */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md">
          <div className="lg:hidden flex items-center gap-2.5 mb-8">
            <div className="w-8 h-8 rounded-lg bg-[#0F2942] flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-[#14B8A6]" />
            </div>
            <span className="text-lg font-semibold text-[#0F2942]">Meridian Care</span>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-8 shadow-[0_1px_3px_rgba(15,41,66,0.05)]">
            <h2 className="text-2xl font-semibold text-[#0F2942] tracking-tight">
              {mode === 'login' ? 'Sign in to operations' : hasExistingUsers ? 'Create staff account' : 'Set up administrator account'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              {mode === 'login'
                ? 'Access patient flow, bed availability, forecasting, and reports.'
                : hasExistingUsers
                  ? 'New accounts start with Hospital Staff access until promoted by an administrator.'
                  : 'First registered account receives Administrator access for this hospital system.'}
            </p>

            {/* Segmented mode switcher */}
            <div className="mt-6 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'login' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'register' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                Create Account
              </button>
            </div>

            {error && (
              <div className="mt-5">
                <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} />
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
              {mode === 'register' && (
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">Full Name</span>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Dr. Alex Morgan"
                    autoComplete="name"
                    className={inputCls}
                    required
                  />
                </label>
              )}

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700">Email Address</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@hospital.org"
                  autoComplete="email"
                  className={inputCls}
                  required
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700">Password</span>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter your password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    className={`${inputCls} pr-10`}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#0F2942] transition-colors cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Sign In'
                    : hasExistingUsers
                      ? 'Create Account'
                      : 'Create Administrator Account'}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
              <div className="h-px flex-1 bg-slate-200" />
              <span>or</span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <button
              type="button"
              onClick={handleGoogle}
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-medium text-[#0F2942] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60 cursor-pointer"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              Continue with Google
            </button>

            <p className="mt-6 text-xs text-slate-500 text-center">
              Synthetic demonstration records are loaded automatically on first sign-in.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
