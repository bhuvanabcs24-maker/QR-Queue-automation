'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { CheckCircle2, ArrowRight, ArrowLeft } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [userName, setUserName] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'details' | 'otp'>('details');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [generatedOtp, setGeneratedOtp] = useState<string | null>(null);

  const fullPhone = `${countryCode}${phoneNumber}`;

  const formatAuthError = (err: unknown, fallback: string) => {
    const msg = err instanceof Error ? err.message : fallback;
    if (/^(load failed|failed to fetch|networkerror)/i.test(msg.trim())) {
      return 'Unable to reach Supabase Auth. Verify NEXT_PUBLIC_SUPABASE_URL in Vercel and ensure your Supabase project is active (not paused).';
    }
    return msg;
  };

  const finishLogin = () => {
    const target = new URLSearchParams(window.location.search).get('redirect') || '';
    router.replace(target === '/doctor' || /^\/location\/[a-zA-Z0-9_-]+$/.test(target) ? target : '/');
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userName.trim() || !phoneNumber.trim()) {
      setError('Please enter your full name and 10-digit mobile number.');
      return;
    }

    if (countryCode === '+91' && phoneNumber.trim().length !== 10) {
      setError('Please enter a valid 10-digit Indian mobile number.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      if (isSupabaseConfigured) {
        const { error: otpError } = await supabase.auth.signInWithOtp({
          phone: fullPhone,
          options: {
            data: { full_name: userName.trim() },
          },
        });
        if (otpError) throw otpError;
        setGeneratedOtp(null);
      } else {
        // Dynamic Real-Time OTP Generation for local testing
        const code = Math.floor(100000 + Math.random() * 900000).toString();
        setGeneratedOtp(code);
      }

      setStep('otp');
    } catch (err: unknown) {
      setError(formatAuthError(err, 'Failed to send OTP code'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otp || otp.length !== 6) {
      setError('Please enter a valid 6-digit code.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      if (isSupabaseConfigured) {
        const { data, error: verifyError } = await supabase.auth.verifyOtp({
          phone: fullPhone,
          token: otp.trim(),
          type: 'sms',
        });

        if (verifyError) throw verifyError;

        if (data?.session) {
          localStorage.setItem('user_name', userName.trim());
          localStorage.setItem('user_phone', fullPhone);
          finishLogin();
        }
      } else {
        if (generatedOtp && otp.trim() === generatedOtp) {
          localStorage.setItem('demo_authenticated_name', userName.trim());
          localStorage.setItem('demo_authenticated_phone', fullPhone);
          localStorage.setItem('user_name', userName.trim());
          localStorage.setItem('user_phone', fullPhone);
          finishLogin();
        } else if (otp.trim() === '123456') {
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
            {step === 'details' ? 'Welcome to QWait' : 'Verify Mobile OTP'}
          </h1>
          <p style={{ color: 'var(--text-secondary, #516672)', fontSize: '0.85rem', lineHeight: '1.4' }}>
            {step === 'details'
              ? 'Enter your name and mobile number to receive a real-time verification OTP.'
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
                placeholder="e.g. Rahul Sharma"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                style={{ width: '100%', padding: '12px 14px', background: '#f4f7f6', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', outline: 'none' }}
                disabled={loading}
                required
              />
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px' }}>
                Mobile Phone Number *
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
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || !userName.trim() || !phoneNumber.trim()}
              style={{ marginTop: '4px', padding: '14px' }}
            >
              {loading ? 'Sending Code...' : 'Send Verification OTP'} <ArrowRight size={18} />
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px', textAlign: 'center' }}>
                Enter 6-Digit OTP Code
              </label>
              <input
                type="text"
                maxLength={6}
                pattern="\d{6}"
                placeholder="123456"
                style={{ width: '100%', padding: '14px', textAlign: 'center', fontSize: '1.5rem', letterSpacing: '0.25em', fontWeight: 'bold', background: '#f4f7f6', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', outline: 'none' }}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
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
                onClick={() => setStep('details')}
                disabled={loading}
              >
                <ArrowLeft size={16} /> Back
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ flex: 2, padding: '12px' }}
                disabled={loading || otp.length !== 6}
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
