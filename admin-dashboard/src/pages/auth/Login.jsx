import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { AlertCircle, Lock, Mail, Store, Shield, Eye, EyeOff } from 'lucide-react';
import Button from '../../components/common/Button';

export default function Login() {
  const { login, isAuthenticated, role, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [wrongPortal, setWrongPortal] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // If already authenticated, immediately redirect to legitimate portal
  useEffect(() => {
    if (isAuthenticated && role) {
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
    }
  }, [isAuthenticated, role, navigate, location]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setWrongPortal(null);

    if (!email.trim() || !password) {
      setError('Please provide both email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await login(email.trim(), password);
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
          <div className="mb-6">
            <h3 className="text-lg font-display font-extrabold text-slate-900">Sign In</h3>
            <p className="text-xs text-slate-500 mt-1">
              Authorized access for Super Administrators and Location / Shop Managers.
            </p>
          </div>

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
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                Password
              </label>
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