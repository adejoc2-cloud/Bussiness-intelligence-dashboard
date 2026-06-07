import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { clearStaffSession, setBusinessId } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { generateBusinessCode } from '../../lib/businessCode';

type Mode = 'login' | 'signup';

const inputClassName =
  'h-12 w-full bg-gray-800 border border-gray-700 rounded-xl px-4 text-base text-white placeholder-gray-500 focus:outline-none focus:border-blue-500';

const primaryButtonClassName =
  'h-12 w-full bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-base transition-all duration-200 px-6 disabled:opacity-60 disabled:cursor-not-allowed';

export default function OwnerLogin() {
  const navigate = useNavigate();

  const [mode, setMode] = useState<Mode>('login');
  const isSignup = mode === 'signup';

  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submitLabel = useMemo(
    () => (isSignup ? 'Create Account' : 'Sign In'),
    [isSignup],
  );

  async function handleSignup() {
    if (!businessName.trim()) {
      throw new Error('Business name is required.');
    }
    if (!email.trim()) {
      throw new Error('Email is required.');
    }
    if (!password) {
      throw new Error('Password is required.');
    }
    if (password !== confirmPassword) {
      throw new Error('Passwords do not match.');
    }

    // Check if email already exists in the system
    const { data: existingBusiness } = await supabase
      .from('businesses')
      .select('owner_email')
      .eq('owner_email', email.trim())
      .maybeSingle();
    
    if (existingBusiness) {
      throw new Error('An account already exists with this email address. Please login instead.');
    }

    const { error: signUpError } = await supabase.auth.signUp({
      email,
      password,
    });
    if (signUpError) throw new Error(signUpError.message);

    const businessCode = generateBusinessCode();
    const { data: business, error: insertError } = await supabase
      .from('businesses')
      .insert({ name: businessName, owner_email: email, business_code: businessCode })
      .select('id, business_code')
      .single();
    if (insertError) throw new Error(insertError.message);
    if (!business?.id) throw new Error('Business record not returned.');

    clearStaffSession();
    setBusinessId(business.id);
    
    // Store business_id in auth metadata for consistency
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      await supabase.auth.updateUser({
        data: { business_id: business.id }
      });
    }
    
    navigate('/owner/dashboard', { replace: true });
  }

  async function handleLogin() {
    if (!email.trim()) {
      throw new Error('Email is required.');
    }
    if (!password) {
      throw new Error('Password is required.');
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (signInError) throw new Error(signInError.message);

    const { data: business, error: fetchError } = await supabase
      .from('businesses')
      .select('id')
      .eq('owner_email', email)
      .maybeSingle();
    if (fetchError) throw new Error(fetchError.message);
    if (!business?.id) throw new Error('No business found for this email.');

    clearStaffSession();
    setBusinessId(business.id);
    
    // Store business_id in auth metadata for consistency
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      await supabase.auth.updateUser({
        data: { business_id: business.id }
      });
    }
    
    navigate('/owner/dashboard', { replace: true });
  }

  async function handleResetPassword() {
    if (!resetEmail.trim()) {
      throw new Error('Email is required.');
    }

    const { error } = await supabase.auth.resetPasswordForEmail(resetEmail);
    if (error) throw new Error(error.message);

    setResetSent(true);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (isSignup) await handleSignup();
      else await handleLogin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center px-4 py-8">
      <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 md:p-10 w-full max-w-md">
        {showResetPassword ? (
          <>
            <div className="text-2xl md:text-3xl font-bold text-white">Reset Password</div>
            <div className="mt-2 text-base text-gray-400">
              Enter your email to receive a password reset link
            </div>

            <form onSubmit={(e) => { e.preventDefault(); setError(null); setLoading(true); handleResetPassword().catch(err => setError(err instanceof Error ? err.message : 'Something went wrong.')).finally(() => setLoading(false)); }} className="mt-8 space-y-4">
              <input
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="Email"
                type="email"
                className={inputClassName}
              />

              {error ? <div className="text-sm text-red-400">{error}</div> : null}
              {resetSent ? <div className="text-sm text-green-400">Password reset email sent! Check your inbox.</div> : null}

              <button
                type="submit"
                disabled={loading || resetSent}
                className={primaryButtonClassName}
              >
                {loading ? 'Please wait…' : 'Send Reset Link'}
              </button>
            </form>

            <div className="mt-6 text-center text-sm text-gray-400">
              <button
                type="button"
                onClick={() => {
                  setShowResetPassword(false);
                  setError(null);
                  setResetSent(false);
                }}
                className="text-blue-400 hover:text-blue-300"
              >
                Back to login
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="text-2xl md:text-3xl font-bold text-white">Welcome Back</div>
            <div className="mt-2 text-base text-gray-400">
              Sign in to your OpsIQ dashboard
            </div>

            <form onSubmit={onSubmit} className="mt-8 space-y-4">
              {isSignup ? (
                <input
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Business name"
                  type="text"
                  className={inputClassName}
                />
              ) : null}

              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                type="email"
                className={inputClassName}
              />

              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                type="password"
                className={inputClassName}
              />

              {isSignup ? (
                <input
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm Password"
                  type="password"
                  className={inputClassName}
                />
              ) : null}

              {error ? <div className="text-sm text-red-400">{error}</div> : null}

              <button
                type="submit"
                disabled={loading}
                className={primaryButtonClassName}
              >
                {loading ? 'Please wait…' : submitLabel}
              </button>
            </form>

            {!isSignup && (
              <div className="mt-4 text-center text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setShowResetPassword(true);
                    setError(null);
                  }}
                  className="text-blue-400 hover:text-blue-300"
                >
                  Forgot password?
                </button>
              </div>
            )}

            <div className="mt-6 text-center text-sm text-gray-400">
              {isSignup ? (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className="text-blue-400 hover:text-blue-300"
                  >
                    Sign in
                  </button>
                </>
              ) : (
                <>
                  Don&apos;t have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError(null);
                    }}
                    className="text-blue-400 hover:text-blue-300"
                  >
                    Sign up
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

