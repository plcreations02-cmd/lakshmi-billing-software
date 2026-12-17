'use client';

import { Button } from '@pl/ui';
import { Loader2, X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  ApiClientError,
  loginOwner,
  registerOwner,
  type AuthSessionResponse,
} from '@/lib/api-client';

export interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onSuccess: (session: AuthSessionResponse) => void;
}

export function AuthModal({
  open,
  initialMode = 'login',
  onClose,
  onSuccess,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('Lakshmi Traders');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const session =
        mode === 'login'
          ? await loginOwner({ email: email.trim(), password })
          : await registerOwner({
              name: name.trim(),
              email: email.trim(),
              password,
              businessName: businessName.trim() || undefined,
            });
      onSuccess(session);
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Unable to reach the authentication service.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'login' ? 'Sign In' : 'Register Owner'}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F97316] text-sm font-bold text-white">
              L
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {mode === 'login'
                  ? 'Sign In to Lakshmi Billing'
                  : 'Register Owner & Business'}
              </h2>
              <p className="text-[11px] text-slate-500">
                Access live GST billing, inventory, and ledgers
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="grid grid-cols-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                mode === 'login'
                  ? 'bg-white text-[#F97316] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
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
              className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                mode === 'register'
                  ? 'bg-white text-[#F97316] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Register Owner
            </button>
          </div>

          {error && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]">
              {error}
            </div>
          )}

          {mode === 'register' && (
            <>
              <div>
                <label
                  htmlFor="auth-name"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Owner Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-business"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Business Name
                </label>
                <input
                  id="auth-business"
                  type="text"
                  minLength={2}
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Lakshmi Traders"
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@lakshmibilling.in"
              className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
              className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
            />
          </div>

          <Button
            type="submit"
            disabled={submitting}
            className="w-full bg-[#F97316] py-2.5 text-sm font-semibold text-white hover:bg-[#EA580C]"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>
              {mode === 'login' ? 'Sign In' : 'Create Business Account'}
            </span>
          </Button>
        </form>
      </div>
    </div>
  );
}
