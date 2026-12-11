'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { CheckCircle2, ArrowRight, ArrowLeft } from 'lucide-react';
import type { User } from '@supabase/supabase-js';

export default function LoginPage() {
  const router = useRouter();
  const [userName, setUserName] = useState('');
  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'details' | 'otp'>('details');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [generatedOtp, setGeneratedOtp] = useState<string | null>(null);

  const fullPhone = `${countryCode}${phoneNumber}`;

  const formatAuthError = (err: unknown, fallback: string) => {
    const msg = err instanceof Error ? err.message : fallback;
    if (/^(load failed|failed to fetch|networkerror)/i.test(msg.trim())) {
      return 'Unable to reach Supabase Auth. Verify NEXT_PUBLIC_SUPABASE_URL in Vercel and ensure your Supabase project is active (not paused).';
    }
    return msg;
  };

  const finishLogin = useCallback(() => {
    const target = new URLSearchParams(window.location.search).get('redirect') || '';
    router.replace(target === '/doctor' || /^\/location\/[a-zA-Z0-9_-]+$/.test(target) ? target : '/');
  }, [router]);

  const persistSupabaseProfile = useCallback((user: User, fallbackName?: string, fallbackPhone?: string) => {
    const resolvedName = (user.user_metadata?.full_name as string | undefined) || fallbackName?.trim() || 'Registered User';
    const resolvedContact =
      (user.user_metadata?.phone_number as string | undefined) ||
      fallbackPhone ||
      user.phone ||
      user.email ||
      'Verified User';
    localStorage.setItem('user_name', resolvedName);
    localStorage.setItem('user_phone', resolvedContact);
  }, []);

  const profileDraftRef = React.useRef({ name: '', phone: '' });
  profileDraftRef.current = {
    name: userName,
    phone: phoneNumber.trim() ? fullPhone : '',
  };

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let active = true;
    const handleSignedIn = (user: User | undefined) => {
      if (!active || !user) return;
      persistSupabaseProfile(
        user,
        profileDraftRef.current.name,
        profileDraftRef.current.phone || undefined
      );
      finishLogin();
    };

    void supabase.auth.getSession().then(({ data: { session } }) => {
      handleSignedIn(session?.user);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        handleSignedIn(session?.user);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [finishLogin, persistSupabaseProfile]);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');

    if (isSupabaseConfigured) {
      const cleanName = userName.trim();
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanName || !cleanEmail) {
        setError('Please enter your full name and email address.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError('Please enter a valid email address.');
        return;
      }
      if (phoneNumber.trim() && countryCode === '+91' && phoneNumber.trim().length !== 10) {
        setError('Please enter a valid 10-digit Indian mobile number, or leave it blank.');
        return;
      }

      setLoading(true);
      try {
        const redirectTarget = new URLSearchParams(window.location.search).get('redirect') || '';
        const emailRedirectTo = redirectTarget
          ? `${window.location.origin}/login?redirect=${encodeURIComponent(redirectTarget)}`
          : `${window.location.origin}/login`;

        const { error: otpError } = await supabase.auth.signInWithOtp({
          email: cleanEmail,
          options: {
            shouldCreateUser: true,
            emailRedirectTo,
            data: {
              full_name: cleanName,
              ...(phoneNumber.trim() ? { phone_number: fullPhone } : {}),
            },
          },
        });
        if (otpError) throw otpError;

        setGeneratedOtp(null);
        setInfoMessage('Check your inbox (and spam folder). Enter the verification code or click the sign-in link in the email.');
        setStep('otp');
      } catch (err: unknown) {
        setError(formatAuthError(err, 'Failed to send verification email'));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!userName.trim() || !phoneNumber.trim()) {
      setError('Please enter your full name and 10-digit mobile number.');
      return;
    }

    if (countryCode === '+91' && phoneNumber.trim().length !== 10) {
      setError('Please enter a valid 10-digit Indian mobile number.');
      return;
    }

    setLoading(true);
    try {
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      setGeneratedOtp(code);
      setStep('otp');
    } catch (err: unknown) {
      setError(formatAuthError(err, 'Failed to send OTP code'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = otp.trim();
    if (!cleanOtp || (isSupabaseConfigured ? !/^\d{6,8}$/.test(cleanOtp) : cleanOtp.length !== 6)) {
      setError(isSupabaseConfigured ? 'Please enter the 6-to-8 digit code from your email.' : 'Please enter a valid 6-digit code.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      if (isSupabaseConfigured) {
        const { data, error: verifyError } = await supabase.auth.verifyOtp({
          email: email.trim().toLowerCase(),
          token: cleanOtp,
          type: 'email',
        });

        if (verifyError) throw verifyError;

        if (data?.session?.user) {
          persistSupabaseProfile(
            data.session.user,
            userName,
            phoneNumber.trim() ? fullPhone : undefined
          );
          finishLogin();
        }
      } else {
        if (generatedOtp && cleanOtp === generatedOtp) {
          localStorage.setItem('demo_authenticated_name', userName.trim());
          localStorage.setItem('demo_authenticated_phone', fullPhone);
          localStorage.setItem('user_name', userName.trim());
          localStorage.setItem('user_phone', fullPhone);
          finishLogin();
        } else if (cleanOtp === '123456') {
          localStorage.setItem('demo_authenticated_name', userName.trim());
          localStorage.setItem('demo_authenticated_phone', fullPhone);
          localStorage.setItem('user_name', userName.trim());
          localStorage.setItem('user_phone', fullPhone);
          finishLogin();
        } else {
          throw new Error(`Invalid code. Use the code sent: ${generatedOtp || '123456'}`);
        }
      }
    } catch (err: unknown) {
      setError(formatAuthError(err, 'Verification failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-content" style={{ justifyContent: 'center', minHeight: '80vh', padding: '16px' }}>
      <div className="card glass" style={{ padding: '32px 24px', gap: '24px', maxWidth: '440px', margin: '0 auto', width: '100%' }}>
        <div style={{ textAlign: 'center' }}>
          <div className="brand-icon" style={{ width: '52px', height: '52px', margin: '0 auto 16px auto', fontSize: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            ⏳
          </div>
          <h1 style={{ fontSize: '1.6rem', fontWeight: 800, marginBottom: '6px' }}>
            {step === 'details' ? 'Welcome to QWait' : isSupabaseConfigured ? 'Verify Email Code' : 'Verify Mobile OTP'}
          </h1>
          <p style={{ color: 'var(--text-secondary, #516672)', fontSize: '0.85rem', lineHeight: '1.4' }}>
            {step === 'details'
              ? isSupabaseConfigured
                ? 'Enter your name and email address to receive an instant verification code.'
                : 'Enter your name and mobile number to receive a real-time verification OTP.'
              : isSupabaseConfigured
                ? `We sent a verification code and sign-in link to ${email.trim().toLowerCase()}.`
                : `We sent a 6-digit confirmation code to ${fullPhone}.`}
          </p>
        </div>

        {/* Real-time Generated OTP notification banner for local test mode */}
        {step === 'otp' && generatedOtp && (
          <div style={{ background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '14px', borderRadius: '12px', fontSize: '0.85rem', color: '#08776b', textAlign: 'center' }}>
            📲 <strong>Real-Time SMS OTP Code:</strong><br />
            <span style={{ fontSize: '1.4rem', fontWeight: 800, letterSpacing: '0.15em', display: 'inline-block', marginTop: '4px', color: 'var(--text-primary)' }}>
              {generatedOtp}
            </span>
          </div>
        )}

        {step === 'otp' && infoMessage && !error && (
          <div style={{ background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '12px', borderRadius: '8px', fontSize: '0.82rem', color: '#08776b', textAlign: 'center', lineHeight: '1.4' }}>
            {infoMessage}
          </div>
        )}

        {error && (
          <div style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.3)', padding: '12px', borderRadius: '8px', fontSize: '0.85rem', color: '#b03737', textAlign: 'center' }}>
            {error}
          </div>
        )}

        {step === 'details' ? (
          <form onSubmit={handleSendOtp} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px' }}>
                Full Name *
              </label>
              <input
                type="text"
                autoComplete="name"
                placeholder="e.g. Rahul Sharma"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                style={{ width: '100%', padding: '12px 14px', background: '#f4f7f6', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', outline: 'none' }}
                disabled={loading}
                required
              />
            </div>

            {isSupabaseConfigured && (
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px' }}>
                  Email Address *
                </label>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ width: '100%', padding: '12px 14px', background: '#f4f7f6', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', outline: 'none' }}
                  disabled={loading}
                  required
                />
              </div>
            )}

            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px' }}>
                {isSupabaseConfigured ? 'Mobile Phone Number (Optional)' : 'Mobile Phone Number *'}
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  style={{
                    width: '110px',
                    padding: '12px 8px',
                    background: '#fff',
                    border: '1px solid var(--border-color)',
                    borderRadius: '8px',
                    color: 'var(--text-primary)',
                    fontSize: '0.9rem',
                    outline: 'none',
                  }}
                >
                  <option value="+91">🇮🇳 +91</option>
                  <option value="+1">🇺🇸 +1</option>
                  <option value="+44">🇬🇧 +44</option>
                  <option value="+971">🇦🇪 +971</option>
                  <option value="+65">🇸🇬 +65</option>
                </select>

                <input
                  type="tel"
                  autoComplete="tel-national"
                  placeholder="98765 43210"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  style={{
                    flex: 1,
                    padding: '12px 14px',
                    background: '#f4f7f6',
                    border: '1px solid var(--border-color)',
                    borderRadius: '8px',
                    color: 'var(--text-primary)',
                    fontSize: '1rem',
                    outline: 'none',
                  }}
                  disabled={loading}
                  required={!isSupabaseConfigured}
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading}
              style={{ marginTop: '4px', padding: '14px' }}
            >
              {loading ? 'Sending Code...' : isSupabaseConfigured ? 'Send Email Verification Code' : 'Send Verification OTP'} <ArrowRight size={18} />
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px', textAlign: 'center' }}>
                {isSupabaseConfigured ? 'Enter Verification Code from Email' : 'Enter 6-Digit OTP Code'}
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={isSupabaseConfigured ? 8 : 6}
                placeholder={isSupabaseConfigured ? '123456' : '123456'}
                style={{ width: '100%', padding: '14px', textAlign: 'center', fontSize: '1.5rem', letterSpacing: '0.25em', fontWeight: 'bold', background: '#f4f7f6', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', outline: 'none' }}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, isSupabaseConfigured ? 8 : 6))}
                disabled={loading}
                required
                autoFocus
              />
            </div>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1, padding: '12px' }}
                onClick={() => {
                  setStep('details');
                  setError('');
                  setInfoMessage('');
                }}
                disabled={loading}
              >
                <ArrowLeft size={16} /> Back
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ flex: 2, padding: '12px' }}
                disabled={loading}
              >
                {loading ? 'Verifying...' : 'Verify & Login'} <CheckCircle2 size={18} />
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
