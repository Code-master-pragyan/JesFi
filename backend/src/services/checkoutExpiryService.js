const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const User = require('../models/User');
const Coupon = require('../models/Coupon');
const PaymentAttempt = require('../models/PaymentAttempt');
const { isTransactionUnsupportedError } = require('./razorpayWebhookProcessor');

const CHECKOUT_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes
const EXPIRY_SWEEP_INTERVAL_MS = 60 * 1000; // 1 minute

/**
 * Atomically reverses coin balance changes when an order is cancelled or expires,
 * guarded by orderDoc.coinsReversed for strict idempotency.
 */
async function reverseOrderCoinsOnCancel(orderDoc, session = null, UserModel = User) {
  if (!orderDoc || orderDoc.coinsReversed) return;
  const applied = Number(orderDoc.coinsApplied) || 0;
  const earned = orderDoc.coinsCredited ? (Number(orderDoc.coinsEarned) || 0) : 0;
  if (applied === 0 && earned === 0) {
    orderDoc.coinsReversed = true;
    return;
  }

  const opts = session ? { session, new: true } : { new: true };
  const netDelta = applied - earned;

  if (netDelta >= 0) {
    if (netDelta > 0) {
      await UserModel.findByIdAndUpdate(
        orderDoc.customer,
        { $inc: { coins: netDelta } },
        opts
      );
    }
  } else {
    const query = UserModel.findById(orderDoc.customer).select('coins');
    const customerUser = session && typeof query.session === 'function' ? await query.session(session) : await query;
    if (customerUser) {
      const currentCoins = Number(customerUser.coins) || 0;
      const nextCoins = Math.max(0, currentCoins + netDelta);
      await UserModel.findByIdAndUpdate(
        orderDoc.customer,
        { $set: { coins: nextCoins } },
        opts
      );
    }
  }

  orderDoc.coinsReversed = true;
}

/**
 * Atomically expires a single awaiting_payment UPI order inside a MongoDB transaction:
 * - Verifies status === 'awaiting_payment', method === 'UPI', payment.status !== 'paid', and paymentExpiresAt <= now
 * - Marks order status = 'cancelled', payment.status = 'expired'
 * - Releases reserved inventory exactly once
 * - Restores coinsApplied exactly once
 * - Marks active/created CHECKOUT_ORDER PaymentAttempts as 'expired'
 */
async function expireSingleAwaitingPaymentOrder(orderId, deps = {}) {
  const OrderModel = deps.OrderModel || Order;
  const ProductModel = deps.ProductModel || Product;
  const UserModel = deps.UserModel || User;
  const PaymentAttemptModel = deps.PaymentAttemptModel || PaymentAttempt;
  const startSessionFn = deps.startSession || (() => mongoose.startSession());
  const now = deps.now instanceof Date ? deps.now : new Date();

  let session = null;
  try {
    session = await startSessionFn();
    session.startTransaction();

    const txOrder = await OrderModel.findById(orderId).session(session);
    if (!txOrder) {
      await session.abortTransaction();
      return { expired: false, reason: 'not_found' };
    }

    if (
      txOrder.status !== 'awaiting_payment' ||
      txOrder.payment?.method !== 'UPI' ||
      txOrder.payment?.status === 'paid'
    ) {
      await session.abortTransaction();
      return { expired: false, reason: 'not_eligible' };
    }

    if (!txOrder.paymentExpiresAt || new Date(txOrder.paymentExpiresAt).getTime() > now.getTime()) {
      await session.abortTransaction();
      return { expired: false, reason: 'not_yet_expired' };
    }

    // Release reserved inventory exactly once
    if (txOrder.inventory?.reserved && !txOrder.inventory?.restored) {
      for (const item of txOrder.items || []) {
        await ProductModel.findByIdAndUpdate(
          item.product,
          { $inc: { stock: item.quantity } },
          { session }
        );
      }
      txOrder.inventory.restored = true;
      txOrder.inventory.restoredAt = now;
    }

    // Restore applied coins exactly once
    await reverseOrderCoinsOnCancel(txOrder, session, UserModel);

    // Release one-time coupon reservation if order expired unpaid
    if (txOrder.couponCode) {
      const CouponModel = deps.CouponModel || Coupon;
      await CouponModel.updateOne(
        { code: txOrder.couponCode, usedBy: txOrder.customer },
        { $pull: { usedBy: txOrder.customer }, $inc: { usageCount: -1 } },
        { session }
      );
    }

    txOrder.status = 'cancelled';
    txOrder.cancellationReason = 'UPI checkout payment expired after 15 minutes';
    txOrder.payment.status = 'expired';
    txOrder.statusHistory = txOrder.statusHistory || [];
    txOrder.statusHistory.push({
      status: 'cancelled',
      at: now,
      actor: null,
      reason: txOrder.cancellationReason
    });

    await txOrder.save({ session });

    await PaymentAttemptModel.updateMany(
      {
        order: txOrder._id,
        flowType: 'CHECKOUT_ORDER',
        status: { $in: ['created', 'active'] }
      },
      {
        $set: {
          status: 'expired',
          reconciliationNotes: 'Checkout expired after 15 minutes without verified payment.'
        }
      },
      { session }
    );

    await session.commitTransaction();
    return { expired: true, orderId: txOrder._id.toString() };
  } catch (err) {
    if (session && session.inTransaction()) {
      await session.abortTransaction().catch(() => {});
    }
    if (isTransactionUnsupportedError(err)) {
      const txErr = new Error('MongoDB replica set transactions are required for atomic checkout expiry.');
      txErr.statusCode = 503;
      txErr.code = 'MONGODB_TRANSACTIONS_REQUIRED';
      throw txErr;
    }
    throw err;
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }
}

/**
 * Sweeps expired awaiting_payment UPI orders in batches.
 */
async function sweepExpiredCheckoutOrders({ limit = 200 } = {}, deps = {}) {
  const OrderModel = deps.OrderModel || Order;
  const now = deps.now instanceof Date ? deps.now : new Date();

  const candidates = await OrderModel.find({
    status: 'awaiting_payment',
    'payment.method': 'UPI',
    'payment.status': { $ne: 'paid' },
    paymentExpiresAt: { $lte: now }
  })
    .select('_id')
    .limit(limit)
    .lean();

  let expiredCount = 0;
  for (const candidate of candidates) {
    try {
      const res = await expireSingleAwaitingPaymentOrder(candidate._id, { ...deps, now });
      if (res.expired) expiredCount++;
    } catch (err) {
      console.warn(`[CheckoutExpiry] Failed expiring order ${candidate._id}:`, err?.message || err);
    }
  }

  return { scanned: candidates.length, expiredCount };
}

function startCheckoutExpiryScheduler(intervalMs = EXPIRY_SWEEP_INTERVAL_MS) {
  let isRunning = false;
  const timer = setInterval(async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      await sweepExpiredCheckoutOrders();
    } catch (err) {
      console.warn('[CheckoutExpiry] Scheduled sweep error:', err?.message || err);
    } finally {
      isRunning = false;
    }
  }, intervalMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  return timer;
}

module.exports = {
  CHECKOUT_EXPIRY_MS,
  EXPIRY_SWEEP_INTERVAL_MS,
  reverseOrderCoinsOnCancel,
  expireSingleAwaitingPaymentOrder,
  sweepExpiredCheckoutOrders,
  startCheckoutExpiryScheduler
};
