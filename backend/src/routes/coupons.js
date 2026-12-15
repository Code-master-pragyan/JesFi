const express = require('express');
const Coupon = require('../models/Coupon');
const Order = require('../models/Order');
const auth = require('../middleware/auth');

const router = express.Router();

/**
 * POST /api/coupons/validate
 * Validates a 6-character uppercase coupon code for the authenticated customer
 * without letting the same account reuse a code.
 */
router.post('/validate', auth, async (req, res) => {
  try {
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      return res.status(400).json({
        success: false,
        message: 'Coupon code must be exactly 6 uppercase letters or digits.'
      });
    }

    const coupon = await Coupon.findOne({ code, isActive: true }).lean();
    if (!coupon) {
      return res.status(404).json({
        success: false,
        message: 'Invalid or unavailable coupon code.'
      });
    }

    const userIdStr = String(req.user._id);
    const alreadyInUsedBy = Array.isArray(coupon.usedBy)
      && coupon.usedBy.some((id) => String(id) === userIdStr);

    if (alreadyInUsedBy) {
      return res.status(400).json({
        success: false,
        message: 'You have already used this coupon code on your account.'
      });
    }

    const existingOrder = await Order.exists({
      customer: req.user._id,
      couponCode: code
    });
    if (existingOrder) {
      return res.status(400).json({
        success: false,
        message: 'You have already used this coupon code on a previous order.'
      });
    }

    return res.json({
      success: true,
      message: `Coupon ${coupon.code} applied! ₹${coupon.discountAmount} discount will be deducted from your total.`,
      data: {
        code: coupon.code,
        discountAmount: Number(coupon.discountAmount) || 0
      }
    });
  } catch (err) {
    console.error('[Coupons] Validate error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to validate coupon code. Please try again.'
    });
  }
});

module.exports = router;
