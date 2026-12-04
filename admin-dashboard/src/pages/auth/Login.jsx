import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { requestPasswordReset, resetPasswordWithOtp } from '../../api/auth';
import {
  getPortalInfoForRole,
  isProductionPortalHost,
} from '../../utils/portalDomain';
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  Mail,
  Store,
  Shield,
  Eye,
  EyeOff,
  ArrowLeft,
  KeyRound,
  RefreshCw,
  Check
} from 'lucide-react';
import Button from '../../components/common/Button';

export default function Login({ initialMode = 'login' }) {
  const { login, isAuthenticated, role, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState(initialMode); // 'login' | 'forgot'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [wrongPortal, setWrongPortal] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Forgot Password flow state
  const [resetEmail, setResetEmail] = useState('');
  const [resetStep, setResetStep] = useState(1); // 1 = request OTP, 2 = enter OTP + new password
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [devDemoCode, setDevDemoCode] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // If already authenticated, immediately redirect to legitimate portal (subdomain in prod, route on localhost)
  useEffect(() => {
    if (!isAuthenticated || !role) return;

    if (isProductionPortalHost()) {
      const targetPortal = getPortalInfoForRole(role);
      if (targetPortal?.homeUrl) {
        window.location.replace(targetPortal.homeUrl);
      }
      return;
    }

    if (role === 'super_admin') {
      const dest = location.state?.from?.pathname?.startsWith('/admin')
        ? location.state.from.pathname
        : '/admin';
      navigate(dest, { replace: true });
    } else if (role === 'shop_manager') {
      const dest = location.state?.from?.pathname?.startsWith('/shop')
        ? location.state.from.pathname
        : '/shop';
      navigate(dest, { replace: true });
    }
  }, [isAuthenticated, role, navigate, location]);

  const switchToForgot = () => {
    setError('');
    setSuccessMsg('');
    setWrongPortal(null);
    setResetEmail(email.trim());
    setResetStep(1);
    setOtpCode('');
    setNewPassword('');
    setConfirmPassword('');
    setDevDemoCode('');
    setMode('forgot');
  };

  const switchToLogin = (prefillEmail) => {
    setError('');
    setWrongPortal(null);
    if (prefillEmail) setEmail(prefillEmail);
    setPassword('');
    setMode('login');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setWrongPortal(null);

    if (!email.trim() || !password) {
      setError('Please provide both email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await login(email.trim(), password);

      // On production subdomains (authentication.jesfi.in), AuthContext.login() already triggers window.location.replace()
      if (isProductionPortalHost()) {
        const targetPortal = getPortalInfoForRole(result.role);
        if (targetPortal?.homeUrl) {
          window.location.replace(targetPortal.homeUrl);
        }
        return;
      }

      // Localhost development routing
      if (result.role === 'super_admin') {
        navigate('/admin', { replace: true });
      } else if (result.role === 'shop_manager') {
        navigate('/shop', { replace: true });
      } else {
        setError('Access denied: User account is not authorized for administrative portals.');
      }
    } catch (err) {
      setError(err.message || 'Login failed. Please verify your credentials.');
      if (err.portalRedirect) {
        setWrongPortal(err.portalRedirect);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestResetOtp = async (e) => {
    if (e) e.preventDefault();
    setError('');
    setSuccessMsg('');
    setDevDemoCode('');

    const target = resetEmail.trim().toLowerCase();
    if (!target) {
      setError('Please enter your registered staff email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestPasswordReset(target);
      setResetStep(2);
      setResendCooldown(60);
      setSuccessMsg(res.message || `Verification code sent to ${target}.`);
      if (res.demoCode) {
        setDevDemoCode(res.demoCode);
      }
    } catch (err) {
      if (err?.data?.remainingSeconds) {
        setResendCooldown(err.data.remainingSeconds);
      }
      setError(err.message || 'Could not send reset code. Please check your email address.');
    } finally {
      setSubmitting(false);
    }
  };

  const hasMinLen = newPassword.length >= 8;
  const hasLettersAndNum = /[a-zA-Z]/.test(newPassword) && /[0-9]/.test(newPassword);
  const passwordsMatch = Boolean(newPassword) && newPassword === confirmPassword;

  const handleResetPasswordSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    const target = resetEmail.trim().toLowerCase();
    const cleanedOtp = otpCode.trim();

    if (cleanedOtp.length !== 6) {
      setError('Please enter the 6-digit verification code sent to your email.');
      return;
    }
    if (!hasMinLen || !hasLettersAndNum) {
      setError('New password must be at least 8 characters and include both letters and a number.');
      return;
    }
    if (!passwordsMatch) {
      setError('New password and confirmation password do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await resetPasswordWithOtp({
        email: target,
        otp: cleanedOtp,
        newPassword,
        confirmPassword
      });
      setSuccessMsg(res.message || 'Password reset successfully! Please sign in with your new password.');
      switchToLogin(target);
    } catch (err) {
      setError(err.message || 'Password reset failed. Please verify your OTP code.');
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="w-10 h-10 border-4 border-slate-200 border-t-[#FFE500] rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8 bg-slate-50">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        {/* Brand Header */}
        <div className="flex flex-col items-center justify-center text-center">
          <div className="inline-flex items-center justify-center mb-3">
            <img
              src="/branding/jesfi-text.png"
              alt="JesFi"
              className="h-11 w-auto object-contain"
            />
          </div>
          <h2 className="text-xl font-display font-black text-[#171717] tracking-tight">Administrative Portal</h2>
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mt-0.5">Super Admin & Operations</p>
        </div>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 shadow-sm border border-slate-200 rounded-3xl sm:px-10">
          {mode === 'login' ? (
            <>
              <div className="mb-6">
                <h3 className="text-lg font-display font-extrabold text-slate-900">Sign In</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Authorized access for Super Administrators and Location / Shop Managers.
                </p>
              </div>

              {successMsg && (
                <div className="mb-5 p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-2.5 text-emerald-800 text-xs font-semibold">
                  <CheckCircle2 size={17} className="text-emerald-600 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

              {error && (
                <div className="mb-5 p-3.5 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-3 text-[#E52222]">
                  <AlertCircle size={18} className="text-[#E52222] shrink-0 mt-0.5" />
                  <div className="text-xs font-semibold text-[#E52222] space-y-1.5">
                    <div>{error}</div>
                    {wrongPortal?.loginUrl && (
                      <a
                        href={wrongPortal.loginUrl}
                        className="inline-block underline font-bold text-[#171717] hover:text-[#E52222]"
                      >
                        Go to {wrongPortal.label} ({wrongPortal.loginUrl})
                      </a>
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Staff Email Address
                  </label>
                  <div className="relative rounded-2xl">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Mail size={16} />
                    </div>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@jesfi.com or manager@jesfi.store"
                      autoComplete="email"
                      required
                      className="block w-full pl-10 pr-3.5 py-3 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] focus:bg-white transition min-h-[48px]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={switchToForgot}
                      className="text-[11px] font-bold text-slate-600 hover:text-slate-950 underline underline-offset-2 transition"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative rounded-2xl">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Lock size={16} />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      autoComplete="current-password"
                      required
                      className="block w-full pl-10 pr-11 py-3 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] focus:bg-white transition min-h-[48px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(p => !p)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 focus:outline-hidden"
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="pt-2">
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    loading={submitting}
                    className="w-full py-3.5 min-h-[48px] font-display font-black text-sm"
                  >
                    Sign In to Console
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <>
              <div className="mb-5">
                <button
                  type="button"
                  onClick={() => switchToLogin()}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-900 mb-3 transition"
                >
                  <ArrowLeft size={14} />
                  <span>Back to Sign In</span>
                </button>
                <h3 className="text-lg font-display font-extrabold text-slate-900">
                  {resetStep === 1 ? 'Reset Your Password' : 'Verify Code & Set Password'}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {resetStep === 1
                    ? 'Enter your registered email address and we will send a 6-digit security verification code.'
                    : `Enter the 6-digit code sent to ${resetEmail.trim().toLowerCase()} and choose a strong new password.`}
                </p>
              </div>

              {successMsg && (
                <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-2.5 text-emerald-800 text-xs font-semibold">
                  <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div>{successMsg}</div>
                    {devDemoCode && (
                      <div className="font-mono text-[11px] bg-emerald-100 px-2 py-0.5 rounded inline-block">
                        Dev OTP: {devDemoCode}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {error && (
                <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2.5 text-[#E52222] text-xs font-semibold">
                  <AlertCircle size={16} className="text-[#E52222] shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {resetStep === 1 ? (
                <form onSubmit={handleRequestResetOtp} className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                      Registered Email Address
                    </label>
                    <div className="relative rounded-2xl">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Mail size={16} />
                      </div>
                      <input
                        type="email"
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="you@example.com"
                        autoComplete="email"
                        required
                        className="block w-full pl-10 pr-3.5 py-3 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] focus:bg-white transition min-h-[48px]"
                      />
                    </div>
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    loading={submitting}
                    className="w-full py-3.5 min-h-[48px] font-display font-black text-sm"
                  >
                    Send 6-Digit Reset Code
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700">
                        6-Digit Verification Code
                      </label>
                      <button
                        type="button"
                        disabled={resendCooldown > 0 || submitting}
                        onClick={handleRequestResetOtp}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-slate-950 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <RefreshCw size={11} />
                        <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend Code'}</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      required
                      className="block w-full px-4 py-3 text-center font-mono text-lg font-black tracking-[0.45em] text-slate-900 bg-slate-50 border border-slate-200 rounded-xl placeholder-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] focus:bg-white transition min-h-[48px]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                      New Password
                    </label>
                    <div className="relative rounded-2xl">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <KeyRound size={16} />
                      </div>
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min 8 characters with letters & number"
                        autoComplete="new-password"
                        required
                        className="block w-full pl-10 pr-11 py-3 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] focus:bg-white transition min-h-[48px]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((p) => !p)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 focus:outline-hidden"
                      >
                        {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                      Confirm New Password
                    </label>
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      autoComplete="new-password"
                      required
                      className="block w-full px-3.5 py-3 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#FFE600] focus:bg-white transition min-h-[48px]"
                    />
                  </div>

                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 text-[11px] space-y-1">
                    <div className={`flex items-center gap-1.5 ${hasMinLen ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
                      <Check size={12} />
                      <span>At least 8 characters</span>
                    </div>
                    <div className={`flex items-center gap-1.5 ${hasLettersAndNum ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
                      <Check size={12} />
                      <span>Includes letters and at least 1 number</span>
                    </div>
                    <div className={`flex items-center gap-1.5 ${passwordsMatch ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
                      <Check size={12} />
                      <span>Passwords match</span>
                    </div>
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    loading={submitting}
                    className="w-full py-3.5 min-h-[48px] font-display font-black text-sm"
                  >
                    Verify Code & Reset Password
                  </Button>
                </form>
              )}
            </>
          )}

          {/* Role access guide */}
          <div className="mt-6 pt-6 border-t border-slate-100 grid grid-cols-2 gap-3 text-center">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
              <Shield size={16} className="mx-auto text-amber-500 mb-1" />
              <p className="text-[11px] font-bold text-slate-900">Super Admin</p>
              <p className="text-[10px] text-slate-400">District & Towns</p>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
              <Store size={16} className="mx-auto text-blue-500 mb-1" />
              <p className="text-[11px] font-bold text-slate-900">Location Manager</p>
              <p className="text-[10px] text-slate-400">Shops & Dispatch</p>
            </div>
          </div>
        </div>

        <p className="text-center text-xs text-slate-400 mt-6 font-medium">
          JesFi Hyperlocal Grocery Delivery Platform &bull; Version 2.0
        </p>
      </div>
    </div>
  );
}