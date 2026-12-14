const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

function normalizePhone10(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

/**
 * Ensures a Shop has a linked User account with role 'shopkeeper' synced
 * from shopkeeperName, shopkeeperEmail (optional), and shopkeeperPhone.
 */
async function syncShopkeeperForShop(shop) {
  if (!shop || !shop._id) return null;

  const phone10 = normalizePhone10(shop.shopkeeperPhone || shop.phone || '');
  if (!phone10) return null;

  const skName = String(shop.shopkeeperName || shop.name || 'Shopkeeper').trim();
  const rawEmail = String(shop.shopkeeperEmail || '').trim().toLowerCase();
  const fallbackEmail = `shopkeeper.${shop._id.toString()}@shopkeeper.jesfi.in`;

  let user = null;
  if (shop.shopkeeperUser) {
    user = await User.findById(shop.shopkeeperUser);
  }
  if (!user) {
    user = await User.findOne({ phone: phone10, role: 'shopkeeper' });
  }

  // Resolve unique email safely (email is optional on the shop form)
  let resolvedEmail = fallbackEmail;
  if (rawEmail && rawEmail.includes('@')) {
    const emailConflict = await User.findOne({
      email: rawEmail,
      ...(user ? { _id: { $ne: user._id } } : {})
    }).select('_id');
    if (!emailConflict) {
      resolvedEmail = rawEmail;
    }
  } else if (user && user.email && !user.email.endsWith('@shopkeeper.jesfi.in')) {
    resolvedEmail = user.email;
  }

  if (user) {
    user.name = skName;
    user.phone = phone10;
    user.email = resolvedEmail;
    user.role = 'shopkeeper';
    user.shop = shop._id;
    user.town = shop.town || user.town;
    user.isActive = shop.isActive !== false;
    await user.save();
  } else {
    const randomPass = crypto.randomBytes(24).toString('hex');
    const passwordHash = await bcrypt.hash(randomPass, 10);
    user = await User.create({
      name: skName,
      email: resolvedEmail,
      phone: phone10,
      passwordHash,
      role: 'shopkeeper',
      shop: shop._id,
      town: shop.town || null,
      isActive: shop.isActive !== false,
      isVerified: true,
      authProvider: 'password'
    });
  }

  if (!shop.shopkeeperUser || String(shop.shopkeeperUser) !== String(user._id) || shop.shopkeeperPhone !== phone10) {
    shop.shopkeeperUser = user._id;
    shop.shopkeeperPhone = phone10;
    await shop.save();
  }

  return user;
}

module.exports = {
  normalizePhone10,
  syncShopkeeperForShop
};
