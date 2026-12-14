import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  User,
  UserCircle2,
  Users,
} from 'lucide-react';
import type { UserProfile } from '../types/recruiting';

interface AuthScreenProps {
  onAuthenticated: (token: string, user: UserProfile) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  // Single-viewport non-scrolling white login page branded iDecide
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [microsoftPending, setMicrosoftPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oauthSetupNote, setOauthSetupNote] = useState<{
    message: string;
    callbackUrl?: string;
  } | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopOAuthPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source && event.source !== popupRef.current) return;
      const payload = event.data as { type?: string; error?: string } | null;
      if (!payload || typeof payload !== 'object') return;

      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        stopOAuthPolling();
        popupRef.current = null;
        try {
          const meRes = await fetch('/api/auth/me', { credentials: 'include' });
          const meData = await meRes.json();
          if (meRes.ok && meData.authenticated && meData.user && meData.token) {
            onAuthenticated(meData.token, meData.user);
          } else {
            setError('Microsoft sign-in completed, but session could not be verified. Please try again.');
          }
        } catch {
          setError('Unable to verify your Microsoft session. Please try again.');
        } finally {
          setMicrosoftPending(false);
          setLoading(false);
        }
      } else if (payload.type === 'OAUTH_AUTH_ERROR') {
        stopOAuthPolling();
        popupRef.current = null;
        setError(payload.error || 'Microsoft authentication failed.');
        setMicrosoftPending(false);
        setLoading(false);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopOAuthPolling();
    };
  }, [onAuthenticated]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOauthSetupNote(null);
    setLoading(true);
    try {
      const endpoint =
        mode === 'login'
          ? '/api/auth/login'
          : mode === 'reset'
          ? '/api/auth/reset-password'
          : '/api/auth/signup';

      const payload =
        mode === 'login'
          ? { email, password }
          : mode === 'reset'
          ? { email, newPassword: password }
          : {
              fullName,
              email,
              password,
              role: 'recruiter',
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'iDecide-Client',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Authentication failed.');
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to authenticate.');
    } finally {
      setLoading(false);
    }
  };

  const handleMicrosoftSignIn = async () => {
    setError(null);
    setOauthSetupNote(null);
    setLoading(true);
    setMicrosoftPending(true);
    try {
      const res = await fetch('/api/auth/microsoft/url', {
        credentials: 'include',
      });
      const data = await res.json();

      if (!res.ok || !data.url) {
        setOauthSetupNote({
          message:
            data.error ||
            'Microsoft account login requires MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in Settings > Secrets.',
          callbackUrl: data.callbackUrl || `${window.location.origin}/auth/callback`,
        });
        setMicrosoftPending(false);
        setLoading(false);
        return;
      }

      const popup = window.open(
        data.url,
        'microsoft_oauth_popup',
        'width=600,height=700,noopener=no'
      );

      if (!popup) {
        setError('Popup was blocked by your browser. Please allow popups for Microsoft Sign-In.');
        setMicrosoftPending(false);
        setLoading(false);
        return;
      }

      popupRef.current = popup;
      stopOAuthPolling();

      pollTimerRef.current = window.setInterval(async () => {
        if (!popupRef.current || popupRef.current.closed) {
          stopOAuthPolling();
          popupRef.current = null;
          try {
            const meRes = await fetch('/api/auth/me', { credentials: 'include' });
            const meData = await meRes.json();
            if (meRes.ok && meData.authenticated && meData.user && meData.token) {
              onAuthenticated(meData.token, meData.user);
              setMicrosoftPending(false);
              setLoading(false);
              return;
            }
          } catch {
            // Fall through to reset spinner
          }
          setMicrosoftPending(false);
          setLoading(false);
        }
      }, 600);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to start Microsoft account authentication.'
      );
      setMicrosoftPending(false);
      setLoading(false);
    }
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-white text-slate-900 flex flex-col justify-between select-none">
      {/* Subtle pale geometric dot accent on far right */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 w-[34%] opacity-40"
        style={{
          backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
          backgroundSize: '20px 20px',
          maskImage: 'linear-gradient(to left, rgba(0,0,0,0.55), transparent)',
          WebkitMaskImage: 'linear-gradient(to left, rgba(0,0,0,0.55), transparent)',
        }}
      />

      {/* Top Left iDecide Brand Header */}
      <header className="relative z-10 px-8 lg:px-14 pt-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <svg
            width="34"
            height="34"
            viewBox="0 0 36 36"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="36" height="36" rx="8" fill="#0B2A7E" />
            <path
              d="M9 22.5L15 16.5L19.5 21L27 12.5"
              stroke="#FFFFFF"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="27" cy="12.5" r="2.2" fill="#519BD6" />
          </svg>
          <span className="font-display text-3xl font-extrabold tracking-tight text-[#0B2A7E]">
            iDecide
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setMode(mode === 'signup' ? 'login' : 'signup');
            setError(null);
            setOauthSetupNote(null);
          }}
          className="text-sm font-medium text-[#0B2A7E] hover:text-[#519BD6] transition-colors cursor-pointer"
        >
          {mode === 'signup' ? 'Already registered? Log In' : 'New here? Sign Up'}
        </button>
      </header>

      {/* Main Single-Viewport Two-Column Layout — Zero Scrolling */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-8 lg:px-14 min-h-0">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-center">
          {/* Left Column: Clean White Instructions List */}
          <div className="lg:col-span-5 space-y-6">
            <h1 className="font-display text-3xl lg:text-[34px] font-semibold tracking-tight text-slate-950">
              {mode === 'signup'
                ? 'Sign Up Instructions'
                : mode === 'reset'
                ? 'Reset Password'
                : 'Login Instructions'}
            </h1>

            <ul className="space-y-5">
              <li className="flex items-start gap-4">
                <Users className="w-5 h-5 text-slate-900 shrink-0 mt-0.5" strokeWidth={1.8} />
                <div>
                  <h2 className="text-[15px] font-semibold text-slate-950">Your Account</h2>
                  <p className="text-sm text-slate-600 leading-relaxed mt-0.5">
                    {mode === 'signup'
                      ? 'Create an account with your email and password, or sign in with Microsoft.'
                      : 'Sign in with your registered email and password, or continue with Microsoft.'}
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-4">
                <BadgeCheck className="w-5 h-5 text-slate-900 shrink-0 mt-0.5" strokeWidth={1.8} />
                <div>
                  <h2 className="text-[15px] font-semibold text-slate-950">Simple AI Hiring</h2>
                  <p className="text-sm text-slate-600 leading-relaxed mt-0.5">
                    Upload a job description and resumes, send unique locked 60-minute assessments,
                    and interview your Top 10% finalists.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-4">
                <ShieldCheck className="w-5 h-5 text-slate-900 shrink-0 mt-0.5" strokeWidth={1.8} />
                <div>
                  <h2 className="text-[15px] font-semibold text-slate-950">Private Workspace</h2>
                  <p className="text-sm text-slate-600 leading-relaxed mt-0.5">
                    Your jobs, resumes, and scores are saved privately to your account.
                  </p>
                </div>
              </li>
            </ul>
          </div>

          {/* Right Column: Floating Rounded White Auth Card */}
          <div className="lg:col-span-7 flex justify-end">
            <div className="w-full max-w-[540px] bg-white rounded-[24px] border border-slate-200/80 shadow-[0_10px_45px_rgba(15,23,42,0.06)] px-8 py-7 lg:px-10 lg:py-8">
              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'signup' && (
                  <div className="space-y-1">
                    <label
                      htmlFor="auth-fullname"
                      className="block text-sm font-medium text-slate-900"
                    >
                      Full Name
                    </label>
                    <div className="relative flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-[#519BD6] focus-within:ring-4 focus-within:ring-[#519BD6]/15 transition-all">
                      <User className="w-4 h-4 text-slate-700 ml-3.5 shrink-0" strokeWidth={1.8} />
                      <input
                        id="auth-fullname"
                        type="text"
                        required
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Full Name"
                        className="w-full h-10 px-3 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="auth-email" className="block text-sm font-medium text-slate-900">
                    Enter E-mail
                  </label>
                  <div className="relative flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-[#519BD6] focus-within:ring-4 focus-within:ring-[#519BD6]/15 transition-all">
                    <UserCircle2
                      className="w-4 h-4 text-slate-700 ml-3.5 shrink-0"
                      strokeWidth={1.8}
                    />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="E-mail"
                      className="w-full h-11 px-3 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-password"
                    className="block text-sm font-medium text-slate-900"
                  >
                    {mode === 'reset' ? 'New Password' : 'Password'}
                  </label>
                  <div className="relative flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-[#519BD6] focus-within:ring-4 focus-within:ring-[#519BD6]/15 transition-all">
                    <Lock className="w-4 h-4 text-slate-700 ml-3.5 shrink-0" strokeWidth={1.8} />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'reset' ? 'Enter new password (6+ chars)' : 'Password'}
                      className="w-full h-11 px-3 pr-10 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 text-slate-700 hover:text-slate-950 cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" strokeWidth={1.8} />
                      ) : (
                        <Eye className="w-4 h-4" strokeWidth={1.8} />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  {mode === 'login' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signup');
                        setError(null);
                        setOauthSetupNote(null);
                      }}
                      className="font-medium text-slate-600 hover:text-[#0B2A7E] cursor-pointer"
                    >
                      Create an account
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError(null);
                        setOauthSetupNote(null);
                      }}
                      className="font-medium text-slate-600 hover:text-[#0B2A7E] cursor-pointer"
                    >
                      Back to Log In
                    </button>
                  )}

                  {mode !== 'reset' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setError(null);
                        setOauthSetupNote(null);
                      }}
                      className="font-medium text-slate-700 hover:text-[#0B2A7E] cursor-pointer"
                    >
                      Forgot Password?
                    </button>
                  )}
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700"
                  >
                    {error}
                  </div>
                )}

                {oauthSetupNote && (
                  <div
                    role="alert"
                    className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 space-y-1"
                  >
                    <p className="font-semibold">Microsoft Account OAuth Not Configured Yet</p>
                    <p className="leading-relaxed">{oauthSetupNote.message}</p>
                    {oauthSetupNote.callbackUrl && (
                      <p className="font-mono text-[11px] bg-white/80 border border-amber-200 rounded px-2 py-1 break-all select-text">
                        Redirect URI: {oauthSetupNote.callbackUrl}
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-lg bg-[#519BD6] hover:bg-[#3F8AC6] text-white text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {loading && !microsoftPending
                    ? 'Please wait…'
                    : mode === 'signup'
                    ? 'Create Account'
                    : mode === 'reset'
                    ? 'Reset Password & Log In'
                    : 'Log In'}
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <div className="flex-1 h-px bg-slate-200" />
                <span className="text-xs text-slate-500">or</span>
                <div className="flex-1 h-px bg-slate-200" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleMicrosoftSignIn}
                className="w-full h-11 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <svg width="17" height="17" viewBox="0 0 21 21" aria-hidden="true">
                  <rect x="1" y="1" width="9" height="9" fill="#F25022" />
                  <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
                  <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
                  <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
                </svg>
                {microsoftPending ? 'Waiting for Microsoft account…' : 'Continue with Microsoft'}
              </button>
              <p className="text-center text-[11px] text-slate-500 mt-2">
                Authenticates with your real Microsoft account via Microsoft Entra ID
              </p>
            </div>
          </div>
        </div>
      </main>

      {/* Clean Bottom Copyright Footer inside Single Viewport */}
      <footer className="relative z-10 px-8 lg:px-14 pb-5 flex items-center justify-between text-xs text-slate-500">
        <div className="flex items-center gap-2">
          <span>Powered by</span>
          <span className="font-display font-bold text-[#0B2A7E]">iDecide</span>
        </div>
        <div>Copyright iDecide All Rights Reserved</div>
        <div className="w-24 hidden sm:block" />
      </footer>
    </div>
  );
};
