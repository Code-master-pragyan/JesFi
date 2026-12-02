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
