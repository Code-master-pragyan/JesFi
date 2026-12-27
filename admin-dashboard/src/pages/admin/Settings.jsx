import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { changePassword, changeEmail } from '../../api/auth';

import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import OrderSuccessAudioSettingsCard from '../../components/settings/OrderSuccessAudioSettingsCard';
import DeliveryRateSettingsCard from '../../components/settings/DeliveryRateSettingsCard';
import CategoryFixedDeliveryCard from '../../components/settings/CategoryFixedDeliveryCard';

import {
  Shield,
  KeyRound,
  Lock,
  Mail,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Clock,
  User,
  ShieldCheck,
  ShieldAlert,
  LogOut,
  RefreshCw,
  Check,
  X,
  FileCheck2,
  Info
} from 'lucide-react';

export default function AdminSettings() {
  const { user, refreshUser, logout } = useAuth();
  const navigate = useNavigate();

  // Email Form State
  const [newEmail, setNewEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [emailSubmitting, setEmailSubmitting] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [emailSuccess, setEmailSuccess] = useState('');

  // Password Form State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Password Visibility Toggles
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // Form Submission & Feedback States
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [lastUpdatedTime, setLastUpdatedTime] = useState(null);

  // Real-Time Password Strength Calculation
  const hasMinLength = newPassword.length >= 8;
  const hasUpper = /[A-Z]/.test(newPassword);
  const hasLower = /[a-z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const hasSpecial = /[^A-Za-z0-9]/.test(newPassword);
  const isMatch = newPassword.length > 0 && newPassword === confirmPassword;
  const isDifferentFromCurrent = !currentPassword || (newPassword !== currentPassword);

  let strengthScore = 0;
  if (hasMinLength) strengthScore += 1;
  if (hasUpper && hasLower) strengthScore += 1;
  if (hasNumber) strengthScore += 1;
  if (hasSpecial) strengthScore += 1;

  const getStrengthLabel = () => {
    if (!newPassword) return { text: 'None', color: 'bg-gray-200', textClass: 'text-gray-400', width: 'w-0' };
    if (strengthScore <= 1) return { text: 'Weak', color: 'bg-rose-500', textClass: 'text-rose-600', width: 'w-1/4' };
    if (strengthScore === 2) return { text: 'Fair', color: 'bg-amber-500', textClass: 'text-amber-600', width: 'w-2/4' };
    if (strengthScore === 3) return { text: 'Good', color: 'bg-blue-500', textClass: 'text-blue-600', width: 'w-3/4' };
    return { text: 'Strong', color: 'bg-emerald-500', textClass: 'text-emerald-600', width: 'w-full' };
  };

  const strength = getStrengthLabel();
  const canSubmit = currentPassword && hasMinLength && (hasUpper || hasLower) && hasNumber && isMatch && isDifferentFromCurrent;

  const handleResetForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError('');
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!currentPassword) {
      setError('Please provide your current Super Admin password.');
      return;
    }

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }

    if (!/[0-9]/.test(newPassword) || !/[a-zA-Z]/.test(newPassword)) {
      setError('New password must contain both letters and at least one number.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Confirmation password does not match new password.');
      return;
    }

    if (currentPassword === newPassword) {
      setError('New password cannot be identical to your current password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await changePassword({
        currentPassword,
        newPassword,
        confirmPassword
      });

      setSuccess(res.message || 'Super Admin password successfully updated!');
      setLastUpdatedTime(new Date());
      handleResetForm();

      if (refreshUser) {
        await refreshUser();
      }
    } catch (err) {
      setError(err.message || 'Failed to update password. Please check your current password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    setEmailError('');
    setEmailSuccess('');

    const trimmedEmail = newEmail.trim().toLowerCase();
    if (!trimmedEmail || !emailPassword) {
      setEmailError('Please enter both your new email address and current password.');
      return;
    }

    setEmailSubmitting(true);
    try {
      const res = await changeEmail({
        currentPassword: emailPassword,
        newEmail: trimmedEmail
      });
      setEmailSuccess(res.message || `Super Admin email updated to ${trimmedEmail}.`);
      setNewEmail('');
      setEmailPassword('');
      if (refreshUser) {
        await refreshUser();
      }
    } catch (err) {
      setEmailError(err.message || 'Failed to update login email.');
    } finally {
      setEmailSubmitting(false);
    }
  };

  const handleSignOutToTest = () => {
    logout();
    navigate('/login', { replace: true });
  };

  // Password rotation health calculation
  const passwordDate = user?.passwordChangedAt ? new Date(user.passwordChangedAt) : null;
  const daysSinceRotation = passwordDate
    ? Math.floor((Date.now() - passwordDate.getTime()) / (1000 * 60 * 60 * 24))
    : null;

  return (
    <div className="space-y-6 pb-12">
      {/* Page Header */}
      <PageHeader
        title="Security & Admin Credentials"
        subtitle="Manage Super Administrator authentication credentials, password rotation policies, and platform security standards."
        badge={<Badge variant="primary" className="bg-[#FFE500] text-slate-950 font-black">SUPER ADMIN</Badge>}
      />

      {/* Account & Security Status Banner */}
      <div className="bg-slate-950 text-white rounded-2xl p-5 sm:p-6 border border-slate-800 shadow-sm relative overflow-hidden">
        <div className="absolute right-0 top-0 w-96 h-96 bg-gradient-to-bl from-yellow-500/10 to-transparent rounded-full blur-2xl pointer-events-none" />
        
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#FFE500] text-slate-950 font-black text-xl flex items-center justify-center font-display shrink-0 shadow-sm">
              {user?.name?.charAt(0)?.toUpperCase() || 'A'}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black text-white">{user?.name || 'Super Administrator'}</h2>
                <Badge variant="success" className="bg-emerald-950 border border-emerald-800 text-emerald-300 text-[10px]">
                  Bcrypt Cost 12 Encrypted
                </Badge>
              </div>
              <p className="text-xs text-slate-400 font-mono mt-0.5">{user?.email || 'Not configured'}</p>
              <div className="flex items-center gap-2 text-xs text-slate-400 mt-2">
                <Shield size={13} className="text-[#FFE500] shrink-0" />
                <span>Territory: <strong>Darrang District, Assam</strong> (Full Authority)</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 pt-4 md:pt-0 border-t border-slate-800 md:border-0 shrink-0">
            <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-4 py-2 text-xs">
              <span className="text-slate-400 block text-[10px] font-bold uppercase tracking-wider">Credential Status</span>
              <div className="flex items-center gap-1.5 mt-0.5 font-bold">
                {daysSinceRotation === null ? (
                  <span className="text-amber-400">Default Provisioned</span>
                ) : daysSinceRotation > 90 ? (
                  <span className="text-rose-400 font-semibold">Rotated {daysSinceRotation} days ago (Due)</span>
                ) : (
                  <span className="text-emerald-400 font-semibold">Active & Healthy ({daysSinceRotation}d)</span>
                )}
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={handleSignOutToTest}
              icon={LogOut}
              className="text-slate-300 hover:text-white border-slate-700 hover:border-slate-500 whitespace-nowrap"
            >
              Sign Out & Test
            </Button>
          </div>
        </div>
      </div>

      {/* Main Grid: Change Password Form (Left) & Platform Security Policies (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Audio Customization & Password Form */}
        <div className="lg:col-span-7 space-y-6">
          {/* Dynamic Per-KM Delivery Fee Configuration */}
          <DeliveryRateSettingsCard />
          <CategoryFixedDeliveryCard />

          {/* Order Completion Celebration Music Configuration */}
          <OrderSuccessAudioSettingsCard />

          {/* Super Admin Email Configuration */}
          <Card
            title="Super Admin Login Email"
            subtitle="Update the primary email address used for Super Admin sign-in and password recovery."
          >
            {emailError && (
              <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-start gap-2.5 text-xs">
                <AlertCircle size={15} className="text-rose-600 shrink-0 mt-0.5" />
                <span>{emailError}</span>
              </div>
            )}

            {emailSuccess && (
              <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 flex items-start gap-2.5 text-xs">
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5" />
                <span>{emailSuccess}</span>
              </div>
            )}

            <form onSubmit={handleEmailSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Current Active Email
                </label>
                <div className="px-3.5 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono text-slate-700">
                  {user?.email || 'Loading...'}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  New Email Address <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                    <Mail size={15} />
                  </div>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="shahmdinjamamulalam5@gmail.com"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 transition"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Confirm Current Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                    <Lock size={15} />
                  </div>
                  <input
                    type="password"
                    value={emailPassword}
                    onChange={(e) => setEmailPassword(e.target.value)}
                    placeholder="Enter current Super Admin password"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 transition"
                    autoComplete="current-password"
                    required
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={emailSubmitting}
                  disabled={!newEmail.trim() || !emailPassword || emailSubmitting}
                  icon={Mail}
                  className="bg-[#FFE500] hover:bg-[#FFE500]/90 text-slate-950 font-black"
                >
                  Update Login Email
                </Button>
              </div>
            </form>
          </Card>

          <Card
            title="Change Super Admin Password"
            subtitle="Choose a strong, unique password to safeguard master district dispatch and administrative controls."
          >
            {/* Feedback Banners */}
            {error && (
              <div className="mb-5 p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-start gap-2.5 text-xs animate-shake">
                <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold">Password Update Failed</p>
                  <p className="text-rose-700 mt-0.5">{error}</p>
                </div>
              </div>
            )}

            {success && (
              <div className="mb-5 p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 flex items-start gap-2.5 text-xs">
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-extrabold text-emerald-950">Password Successfully Updated</p>
                  <p className="text-emerald-800 mt-0.5">{success}</p>
                  {lastUpdatedTime && (
                    <p className="text-[10px] text-emerald-700/80 font-mono mt-1">
                      Recorded on: {lastUpdatedTime.toLocaleTimeString()} ({lastUpdatedTime.toLocaleDateString()})
                    </p>
                  )}
                </div>
              </div>
            )}

            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              {/* Current Password */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Current Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                    <Lock size={15} />
                  </div>
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Enter existing Super Admin password"
                    className="w-full pl-10 pr-10 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 transition"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent(!showCurrent)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-600"
                    tabIndex={-1}
                  >
                    {showCurrent ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <p className="text-[11px] text-gray-400 mt-1">Required to authenticate this security change.</p>
              </div>

              {/* New Password */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  New Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                    <KeyRound size={15} />
                  </div>
                  <input
                    type={showNew ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter minimum 8 character strong password"
                    className="w-full pl-10 pr-10 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 transition"
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew(!showNew)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-600"
                    tabIndex={-1}
                  >
                    {showNew ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>

                {/* Password Strength Indicator */}
                {newPassword && (
                  <div className="mt-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-gray-600">Password Strength:</span>
                      <span className={`font-black ${strength.textClass}`}>{strength.text}</span>
                    </div>
                    <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                      <div className={`h-full ${strength.color} ${strength.width} transition-all duration-300`} />
                    </div>
                  </div>
                )}
              </div>

              {/* Confirm New Password */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Confirm New Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                    <CheckCircle2 size={15} />
                  </div>
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-type new password"
                    className="w-full pl-10 pr-10 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 transition"
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm(!showConfirm)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-600"
                    tabIndex={-1}
                  >
                    {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {confirmPassword && (
                  <p className={`text-[11px] font-bold mt-1 flex items-center gap-1 ${isMatch ? 'text-emerald-600' : 'text-rose-500'}`}>
                    {isMatch ? (
                      <>
                        <Check size={12} />
                        <span>Passwords match</span>
                      </>
                    ) : (
                      <>
                        <X size={12} />
                        <span>Passwords do not match yet</span>
                      </>
                    )}
                  </p>
                )}
              </div>

              {/* Live Password Requirements Checklist */}
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl text-xs space-y-1.5">
                <span className="font-extrabold text-slate-900 block text-[11px] uppercase tracking-wider mb-1">
                  Security Checklist
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                  <div className={`flex items-center gap-1.5 ${hasMinLength ? 'text-emerald-700 font-bold' : 'text-gray-400'}`}>
                    {hasMinLength ? <Check size={13} className="text-emerald-600 shrink-0" /> : <div className="w-3.5 h-3.5 rounded-full border border-gray-300 shrink-0" />}
                    <span>At least 8 characters</span>
                  </div>

                  <div className={`flex items-center gap-1.5 ${(hasUpper || hasLower) ? 'text-emerald-700 font-bold' : 'text-gray-400'}`}>
                    {(hasUpper || hasLower) ? <Check size={13} className="text-emerald-600 shrink-0" /> : <div className="w-3.5 h-3.5 rounded-full border border-gray-300 shrink-0" />}
                    <span>Contains letters (A-Z, a-z)</span>
                  </div>

                  <div className={`flex items-center gap-1.5 ${hasNumber ? 'text-emerald-700 font-bold' : 'text-gray-400'}`}>
                    {hasNumber ? <Check size={13} className="text-emerald-600 shrink-0" /> : <div className="w-3.5 h-3.5 rounded-full border border-gray-300 shrink-0" />}
                    <span>Contains at least 1 number</span>
                  </div>

                  <div className={`flex items-center gap-1.5 ${hasSpecial ? 'text-emerald-700 font-bold' : 'text-gray-400'}`}>
                    {hasSpecial ? <Check size={13} className="text-emerald-600 shrink-0" /> : <div className="w-3.5 h-3.5 rounded-full border border-gray-300 shrink-0" />}
                    <span>Special character (optional)</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5">
                {(currentPassword || newPassword || confirmPassword) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleResetForm}
                    disabled={submitting}
                    className="w-full sm:w-auto"
                  >
                    Reset Form
                  </Button>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={submitting}
                  disabled={!canSubmit || submitting}
                  icon={ShieldCheck}
                  className="w-full sm:w-auto bg-[#FFE500] hover:bg-[#FFE500]/90 text-slate-950 font-black shadow-xs disabled:opacity-50"
                >
                  Save New Password
                </Button>
              </div>
            </form>
          </Card>
        </div>

        {/* Right Column: Platform Security Policies & Best Practices */}
        <div className="lg:col-span-5 space-y-6">
          {/* Security Standards Card */}
          <Card
            title="District Security Standards"
            subtitle="JesFi master architectural policies enforced across all portals."
          >
            <div className="space-y-4 text-xs">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-200/60 mt-0.5">
                  <Lock size={15} />
                </div>
                <div>
                  <h4 className="font-extrabold text-slate-900">Bcrypt Salt Cost 12</h4>
                  <p className="text-slate-500 text-[11px] mt-0.5">
                    Passwords are computationally hashed with an adaptive cost factor of 12. Plaintext credentials are never stored or transmitted in server logs.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0 border border-blue-200/60 mt-0.5">
                  <Clock size={15} />
                </div>
                <div>
                  <h4 className="font-extrabold text-slate-900">7-Day Ephemeral Token Lifecycle</h4>
                  <p className="text-slate-500 text-[11px] mt-0.5">
                    Session tokens are signed with HMAC-SHA256 and expire strictly after 7 days, preventing stale administrative sessions on public terminals.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 border border-amber-200/60 mt-0.5">
                  <ShieldAlert size={15} />
                </div>
                <div>
                  <h4 className="font-extrabold text-slate-900">Brute-Force Rate Limiting</h4>
                  <p className="text-slate-500 text-[11px] mt-0.5">
                    Password update requests are restricted to 10 attempts per 15 minutes per IP address to eliminate credential stuffing and dictionary attacks.
                  </p>
                </div>
              </div>
            </div>
          </Card>

          {/* Super Admin Best Practices Card */}
          <div className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-2xl text-xs text-amber-900">
            <div className="flex items-center gap-2 font-bold mb-1.5 text-amber-950">
              <Info size={16} className="text-amber-700 shrink-0" />
              <span>Recommended Rotation Policy</span>
            </div>
            <p className="text-[11px] text-amber-800/90 leading-relaxed">
              Super Admin controls all merchant shops, orders, riders, and financial balances across <strong>Darrang District</strong>. We strongly recommend rotating your administrative password every <strong>60 to 90 days</strong> and never sharing it with Town Managers.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
