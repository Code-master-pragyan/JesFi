const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../src/models/User');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 10) {
    return 'SUPER_ADMIN_PASSWORD must be at least 10 characters long.';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'SUPER_ADMIN_PASSWORD must include uppercase, lowercase, and numeric characters.';
  }
  return null;
}

/**
 * Safely bootstraps a single super_admin user without touching other collections
 * or overwriting existing accounts.
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {{ mongooseLib?: typeof mongoose, bcryptLib?: typeof bcrypt, UserModel?: typeof User }} deps
 */
async function bootstrapSuperAdmin(env = process.env, deps = {}) {
  const mongooseLib = deps.mongooseLib || mongoose;
  const bcryptLib = deps.bcryptLib || bcrypt;
  const UserModel = deps.UserModel || User;

  const mongoUri = env.MONGODB_URI && String(env.MONGODB_URI).trim();
  const rawEmail = env.SUPER_ADMIN_EMAIL && String(env.SUPER_ADMIN_EMAIL).trim();
  const password = env.SUPER_ADMIN_PASSWORD && String(env.SUPER_ADMIN_PASSWORD);
  const name = env.SUPER_ADMIN_NAME && String(env.SUPER_ADMIN_NAME).trim();

  const missing = [];
  if (!mongoUri) missing.push('MONGODB_URI');
  if (!rawEmail) missing.push('SUPER_ADMIN_EMAIL');
  if (!password) missing.push('SUPER_ADMIN_PASSWORD');
  if (!name) missing.push('SUPER_ADMIN_NAME');

  if (missing.length > 0) {
    throw new Error(`Missing required environment variable(s): ${missing.join(', ')}`);
  }

  const email = rawEmail.toLowerCase();
  if (!EMAIL_REGEX.test(email)) {
    throw new Error('SUPER_ADMIN_EMAIL is not a valid email address.');
  }

  const passwordError = validatePasswordStrength(password);
  if (passwordError) {
    throw new Error(passwordError);
  }

  let didConnect = false;
  try {
    if (mongooseLib.connection.readyState !== 1) {
      await mongooseLib.connect(mongoUri);
      didConnect = true;
    }

    const existing = await UserModel.findOne({ email });
    if (existing) {
      throw new Error(`Refusing to overwrite existing account for email: ${email}`);
    }

    const passwordHash = await bcryptLib.hash(password, 12);
    const created = await UserModel.create({
      name,
      email,
      passwordHash,
      role: 'super_admin',
      isActive: true,
    });

    return {
      id: String(created._id || created.id),
      name: created.name,
      email: created.email,
      role: created.role,
    };
  } finally {
    if (didConnect || mongooseLib.connection.readyState === 1) {
      await mongooseLib.disconnect().catch(() => {});
    }
  }
}

if (require.main === module) {
  bootstrapSuperAdmin()
    .then((user) => {
      console.log(`[create:super-admin] Super Admin created: ${user.email} (role: ${user.role})`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(`[create:super-admin] Failed: ${err.message}`);
      process.exit(1);
    });
}

module.exports = {
  bootstrapSuperAdmin,
  validatePasswordStrength,
};
