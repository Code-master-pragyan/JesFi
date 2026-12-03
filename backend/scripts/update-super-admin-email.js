const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../src/models/User');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Safely updates the existing Super Admin user's email without overwriting
 * passwords, sessions, or other accounts.
 */
async function updateSuperAdminEmail(targetEmail, deps = {}) {
  const mongooseLib = deps.mongooseLib || mongoose;
  const UserModel = deps.UserModel || User;
  const mongoUri = (deps.mongoUri ?? process.env.MONGODB_URI ?? '').trim();

  const normalizedEmail = typeof targetEmail === 'string' ? targetEmail.trim().toLowerCase() : '';
  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
    throw new Error('A valid target Super Admin email address is required.');
  }

  if (!mongoUri && mongooseLib.connection.readyState !== 1) {
    throw new Error('MONGODB_URI is required to update the Super Admin email.');
  }

  let didConnect = false;
  try {
    if (mongooseLib.connection.readyState !== 1) {
      await mongooseLib.connect(mongoUri);
      didConnect = true;
    }

    const superAdmin = await UserModel.findOne({ role: 'super_admin' });
    if (!superAdmin) {
      throw new Error('No existing super_admin account found in database.');
    }

    if (superAdmin.email === normalizedEmail) {
      return {
        updated: false,
        id: String(superAdmin._id),
        email: superAdmin.email,
        message: `Super Admin email is already set to ${normalizedEmail}.`
      };
    }

    const collision = await UserModel.findOne({
      email: normalizedEmail,
      _id: { $ne: superAdmin._id }
    }).select('_id role');

    if (collision) {
      throw new Error(`Email ${normalizedEmail} is already in use by another account (${collision.role}).`);
    }

    const previousEmail = superAdmin.email;
    superAdmin.email = normalizedEmail;
    await superAdmin.save();

    return {
      updated: true,
      id: String(superAdmin._id),
      previousEmail,
      email: superAdmin.email,
      message: `Super Admin email updated from ${previousEmail} to ${superAdmin.email}.`
    };
  } finally {
    if (didConnect || mongooseLib.connection.readyState === 1) {
      await mongooseLib.disconnect().catch(() => {});
    }
  }
}

if (require.main === module) {
  const emailArg = process.argv[2] || process.env.SUPER_ADMIN_EMAIL;
  updateSuperAdminEmail(emailArg)
    .then((res) => {
      console.log(`[update:super-admin-email] ${res.message}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(`[update:super-admin-email] Failed: ${err.message}`);
      process.exit(1);
    });
}

module.exports = {
  updateSuperAdminEmail
};
