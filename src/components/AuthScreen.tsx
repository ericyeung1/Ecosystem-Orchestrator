import React, { useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import type { AuthUser, PortalConfig } from '../types.ts';

interface AuthScreenProps {
  config: PortalConfig;
  returnTo: string | null;
  onAuthenticated: (user: AuthUser, redirectTo: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  config,
  returnTo,
  onAuthenticated,
}) => {
  const isBootstrap = config.bootstrapRequired;
  const [username, setUsername] = useState(config.ownerSub || 'owner');
  const [displayName, setDisplayName] = useState('Owner');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (isBootstrap) {
      if (password.length < 8) {
        setErrorMsg('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = isBootstrap ? '/auth/bootstrap' : '/auth/login';
      const payload = isBootstrap
        ? { name: displayName.trim() || 'Owner', password, returnTo }
        : { username: username.trim() || config.ownerSub, password, returnTo };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          data?.error?.message ||
          (res.status === 429
            ? 'Too many attempts. Please wait before trying again.'
            : 'Authentication failed.');
        setErrorMsg(msg);
        return;
      }

      if (data?.user) {
        onAuthenticated(data.user as AuthUser, data.redirectTo || '/');
      }
    } catch {
      setErrorMsg('Unable to reach the authentication service.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0b0e14] text-[#d1d4dc] flex flex-col justify-center px-4 py-12">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8">
          <p className="text-xs font-medium text-[#787b86]">
            Unified Identity · Ed25519 SSO
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#d1d4dc]">
            {isBootstrap ? 'Claim Owner Account' : 'Sign in to Ecosystem Shell'}
          </h1>
          <p className="mt-2 text-sm text-[#787b86] leading-relaxed">
            {isBootstrap
              ? `Create the initial password for ${config.ownerSub}. This one-time setup locks immediately after completion.`
              : 'One session signs you into Ecosystem Shell, Terminal, and StratLab-Pro.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="eco-card p-6 space-y-5">
          {returnTo && (
            <div className="border-b border-[#2a2e39] pb-4 text-xs text-[#787b86]">
              <span>After sign-in, continue to </span>
              <span className="text-[#d1d4dc] break-all">{returnTo}</span>
            </div>
          )}

          {isBootstrap ? (
            <div>
              <label htmlFor="eco-name" className="block text-xs font-medium text-[#d1d4dc] mb-2">
                Display Name
              </label>
              <input
                id="eco-name"
                type="text"
                maxLength={80}
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] rounded-[8px] border border-[#2a2e39] bg-[#0b0e14] px-3.5 py-2.5 text-sm text-[#d1d4dc] placeholder-[#787b86] focus:border-[#2962ff] focus:outline-none"
                placeholder="Owner"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="eco-username" className="block text-xs font-medium text-[#d1d4dc] mb-2">
                Account Subject
              </label>
              <input
                id="eco-username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full min-h-[44px] rounded-[8px] border border-[#2a2e39] bg-[#0b0e14] px-3.5 py-2.5 text-sm text-[#d1d4dc] placeholder-[#787b86] focus:border-[#2962ff] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="eco-password" className="block text-xs font-medium text-[#d1d4dc] mb-2">
              {isBootstrap ? 'Owner Password (8+ characters)' : 'Password'}
            </label>
            <input
              id="eco-password"
              type="password"
              autoComplete={isBootstrap ? 'new-password' : 'current-password'}
              required
              minLength={isBootstrap ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full min-h-[44px] rounded-[8px] border border-[#2a2e39] bg-[#0b0e14] px-3.5 py-2.5 text-sm text-[#d1d4dc] placeholder-[#787b86] focus:border-[#2962ff] focus:outline-none"
              placeholder="Enter password"
            />
          </div>

          {isBootstrap && (
            <div>
              <label
                htmlFor="eco-confirm-password"
                className="block text-xs font-medium text-[#d1d4dc] mb-2"
              >
                Confirm Password
              </label>
              <input
                id="eco-confirm-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full min-h-[44px] rounded-[8px] border border-[#2a2e39] bg-[#0b0e14] px-3.5 py-2.5 text-sm text-[#d1d4dc] placeholder-[#787b86] focus:border-[#2962ff] focus:outline-none"
                placeholder="Re-enter password"
              />
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[8px] border border-[#ef5350]/40 bg-[#ef5350]/10 px-3.5 py-2.5 text-xs text-[#ef5350]"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="eco-touch w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#2962ff] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1e53e5] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {isBootstrap ? (
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            ) : (
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {submitting
                ? isBootstrap
                  ? 'Setting up account...'
                  : 'Signing in...'
                : isBootstrap
                  ? 'Save Owner Password'
                  : 'Sign In'}
            </span>
          </button>
        </form>

        <p className="mt-5 text-xs text-[#787b86] leading-relaxed">
          Session cookies are HttpOnly and Ed25519-signed. Terminal and StratLab-Pro remain directly accessible with local fallback login.
        </p>
      </div>
    </div>
  );
};
