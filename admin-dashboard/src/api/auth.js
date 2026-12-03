import apiClient from './client';

/**
 * Authenticates user credentials against JesFi backend.
 * Supports super_admin and shop_manager roles.
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{ token: string, user: object, message: string }>}
 */
export async function loginUser(email, password) {
  return apiClient('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  });
}

/**
 * Retrieves the current authenticated user record with populated shop and town context.
 * Used during session restoration to verify token validity.
 * @returns {Promise<object>}
 */
export async function getMe() {
  return apiClient('/auth/me', {
    method: 'GET'
  });
}

/**
 * Changes authenticated user's password.
 * @param {{ currentPassword: string, newPassword: string, confirmPassword?: string }} data
 * @returns {Promise<{ success: boolean, message: string, passwordChangedAt?: string }>}
 */
export async function changePassword(data) {
  return apiClient('/auth/change-password', {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

/**
 * Updates authenticated user's login email after verifying current password.
 * @param {{ currentPassword: string, newEmail: string }} data
 */
export async function changeEmail(data) {
  return apiClient('/auth/change-email', {
    method: 'PUT',
    body: JSON.stringify(data)
  });
}

/**
 * Requests a 6-digit password reset verification code via email.
 * @param {string} email
 */
export async function requestPasswordReset(email) {
  return apiClient('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email })
  });
}

/**
 * Verifies the 6-digit email OTP and updates password.
 * @param {{ email: string, otp: string, newPassword: string, confirmPassword: string }} data
 */
export async function resetPasswordWithOtp(data) {
  return apiClient('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(data)
  });
}
