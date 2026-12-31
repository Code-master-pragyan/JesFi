const crypto = require('crypto');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const User = require('../models/User');
const PaymentAttempt = require('../models/PaymentAttempt');
const orderEvents = require('./orderEvents');
const razorpayService = require('./razorpayService');
const {
  confirmVerifiedCheckoutPayment,
  processRazorpayWebhook,
  isTransactionUnsupportedError
} = require('./razorpayWebhookProcessor');
const { expireSingleAwaitingPaymentOrder } = require('./checkoutExpiryService');
const { runWithTransactionRetry } = require('../utils/transactionRetry');

const LOCK_TTL_MS = 30 * 1000;
const QR_DEFAULT_EXPIRY_SECONDS = 600; // 10 minutes
const STATUS_RECONCILE_COOLDOWN_MS = 4000;
const inFlightStatusReconcile = new Map();
const recentStatusReconcileAt = new Map();

class OrderPaymentError extends Error {
  constructor(message, { statusCode = 400, code = 'ORDER_PAYMENT_ERROR', data = null, detail = null } = {}) {
    super(message);
    this.name = 'OrderPaymentError';
    this.statusCode = statusCode;
    this.code = code;
    this.data = data;
    this.detail = detail;
  }
}

function formatCheckoutOrderResponse(order, keyId) {
  return {
    orderId: (order._id || order.id).toString(),
    keyId,
    razorpayOrderId: order.payment?.razorpay?.razorpayOrderId || null,
    amountPaise: order.payment?.razorpay?.amountPaise || Math.round(Number(order.totalAmount || 0) * 100),
    amount: Number(order.totalAmount || 0),
    currency: 'INR',
    receipt: order.payment?.razorpay?.receipt || '',
    customer: {
      name: order.customerName || 'Customer',
      phone: order.phone || ''
    }
  };
}

function formatQrResponse(order) {
  return {
    orderId: (order._id || order.id).toString(),
    qrCodeId: order.payment?.razorpay?.qrCodeId || null,
    qrImageUrl: order.payment?.razorpay?.qrImageUrl || '',
    amount: Number(order.totalAmount || 0),
    expiresAt: order.payment?.razorpay?.expiresAt || null,
    paymentStatus: order.payment?.status || 'pending'
  };
}

function formatPaymentStatusResponse(order, latestAttempt = null) {
  const payId = order.payment?.razorpay?.paymentId || null;
  const method = order.payment?.method || 'COD';
  const status = order.payment?.status || 'pending';
  const isEligibleForFulfillment =
    order.status !== 'cancelled' &&
    order.status !== 'awaiting_payment' &&
    (method === 'COD' || status === 'paid');
  const canUseQrFallback =
    method === 'COD' &&
    order.status === 'out_for_delivery' &&
    !['paid', 'collected'].includes(status);

  return {
    orderId: (order._id || order.id).toString(),
    orderStatus: order.status,
    method,
    status,
    amount: Number(order.totalAmount || 0),
    paymentAttemptStatus: latestAttempt?.status || null,
    isEligibleForFulfillment,
    canUseQrFallback,
    qrStatus: order.payment?.razorpay?.qrStatus || '',
    expiresAt: order.payment?.razorpay?.expiresAt || null,
    paidAt: order.payment?.razorpay?.paidAt || null,
    paymentReference: payId || (status === 'collected' ? 'CASH_COLLECTED' : null)
  };
}

function isQrActiveAndUnexpired(order, now = new Date()) {
  const rz = order.payment?.razorpay;
  if (!rz?.qrCodeId || !rz?.qrImageUrl) return false;
  if (order.payment?.status !== 'qr_created') return false;
  if (!rz.expiresAt) return false;
  return new Date(rz.expiresAt).getTime() > now.getTime();
}

/**
 * Customer initiates Razorpay Standard Checkout for an awaiting_payment UPI order.
 * Uses Razorpay Orders API (POST /v1/orders) with server-authoritative amount in paise.
 */
async function createCheckoutRazorpayOrder({ orderId, customerId }, deps = {}) {
  const OrderModel = deps.OrderModel || Order;
  const PaymentAttemptModel = deps.PaymentAttemptModel || PaymentAttempt;
  const rzp = deps.razorpayService || razorpayService;

  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw new OrderPaymentError('Invalid order ID format.', { statusCode: 400, code: 'INVALID_ORDER_ID' });
  }

  const order = await OrderModel.findById(orderId);
  if (!order) {
    throw new OrderPaymentError('Order not found.', { statusCode: 404, code: 'ORDER_NOT_FOUND' });
  }

  if (!order.customer || !order.customer.equals(customerId)) {
    throw new OrderPaymentError('Access denied. You can only initiate payment for your own order.', {
      statusCode: 403,
      code: 'FORBIDDEN'
    });
  }

  if (order.payment?.method !== 'UPI') {
    throw new OrderPaymentError('Razorpay Standard Checkout is only supported for UPI orders.', {
      statusCode: 400,
      code: 'INVALID_PAYMENT_METHOD'
    });
  }

  if (order.status === 'cancelled' || order.payment?.status === 'expired') {
    throw new OrderPaymentError('Cannot initiate payment for a cancelled or expired order.', {
      statusCode: 400,
      code: 'ORDER_CANCELLED_OR_EXPIRED'
    });
  }

  if (order.status === 'awaiting_payment' && order.paymentExpiresAt && new Date(order.paymentExpiresAt).getTime() <= Date.now()) {
    await expireSingleAwaitingPaymentOrder(order._id, deps).catch(() => {});
    throw new OrderPaymentError('Checkout session has expired. Please place a new order.', {
      statusCode: 400,
      code: 'ORDER_PAYMENT_EXPIRED'
    });
  }

  if (order.payment?.status === 'paid' || order.status !== 'awaiting_payment') {
    throw new OrderPaymentError('Payment has already been completed or order is no longer awaiting payment.', {
      statusCode: 400,
      code: 'ORDER_NOT_AWAITING_PAYMENT'
    });
  }

  const amountPaise = Math.round(Number(order.totalAmount) * 100);
  if (!Number.isInteger(amountPaise) || amountPaise < 100) {
    throw new OrderPaymentError('Order payable amount must be at least ₹1.00 for Razorpay Checkout.', {
      statusCode: 400,
      code: 'INVALID_ORDER_AMOUNT'
    });
  }

  const keyId = rzp.getPublicKeyId();

  // Idempotent return if Razorpay Order already exists on this pending UPI order
  if (order.payment?.razorpay?.razorpayOrderId) {
    return { isExisting: true, data: formatCheckoutOrderResponse(order, keyId) };
  }

  // DB atomic lock to prevent concurrent duplicate Razorpay Order creation
  const now = new Date();
  const lockToken = crypto.randomBytes(12).toString('hex');
  const lockExpiresAt = new Date(now.getTime() + LOCK_TTL_MS);

  const lockedOrder = await OrderModel.findOneAndUpdate(
    {
      _id: orderId,
      customer: customerId,
      status: 'awaiting_payment',
      'payment.method': 'UPI',
      'payment.status': { $in: ['pending', 'failed'] },
      $and: [
        {
          $or: [
            { 'payment.razorpay.razorpayOrderId': { $exists: false } },
            { 'payment.razorpay.razorpayOrderId': null },
            { 'payment.razorpay.razorpayOrderId': '' }
          ]
        },
        {
          $or: [
            { 'payment.razorpay.qrLockExpiresAt': { $exists: false } },
            { 'payment.razorpay.qrLockExpiresAt': null },
            { 'payment.razorpay.qrLockExpiresAt': { $lte: now } }
          ]
        }
      ]
    },
    {
      $set: {
        'payment.razorpay.qrLockToken': lockToken,
        'payment.razorpay.qrLockExpiresAt': lockExpiresAt
      }
    },
    { new: true }
  );

  if (!lockedOrder) {
    const latest = await OrderModel.findById(orderId);
    if (latest?.payment?.razorpay?.razorpayOrderId) {
      return { isExisting: true, data: formatCheckoutOrderResponse(latest, keyId) };
    }
    throw new OrderPaymentError('Payment initiation is already in progress. Please retry in a moment.', {
      statusCode: 409,
      code: 'CHECKOUT_INIT_IN_PROGRESS'
    });
  }

  const releaseLock = async () => {
    await OrderModel.updateOne(
      { _id: orderId, 'payment.razorpay.qrLockToken': lockToken },
      {
        $unset: { 'payment.razorpay.qrLockToken': '' },
        $set: { 'payment.razorpay.qrLockExpiresAt': null }
      }
    ).catch(() => { });
  };

  const receipt = `jesfi_${order._id.toString().slice(-12)}_${Date.now().toString(36)}`;
  let rzpOrder;
  try {
    rzpOrder = await rzp.createRazorpayOrder({
      amountPaise,
      currency: 'INR',
      receipt,
      notes: {
        orderId: order._id.toString(),
        customerId: customerId.toString()
      }
    });
  } catch (err) {
    await releaseLock();
    throw err;
  }

  try {
    await PaymentAttemptModel.create({
      order: order._id,
      customer: order.customer,
      flowType: 'CHECKOUT_ORDER',
      razorpayOrderId: rzpOrder.razorpayOrderId,
      receipt: rzpOrder.receipt,
      amountPaise: rzpOrder.amountPaise,
      currency: 'INR',
      status: 'created',
      requiresRefund: false
    });

    const updatedOrder = await OrderModel.findOneAndUpdate(
      { _id: orderId, 'payment.razorpay.qrLockToken': lockToken },
      {
        $set: {
          'payment.status': 'pending',
          'payment.depositStatus': 'not_applicable',
          'payment.razorpay.razorpayOrderId': rzpOrder.razorpayOrderId,
          'payment.razorpay.receipt': rzpOrder.receipt,
          'payment.razorpay.amountPaise': rzpOrder.amountPaise,
          'payment.razorpay.signatureVerified': false,
          'payment.razorpay.qrLockExpiresAt': null
        },
        $unset: {
          'payment.razorpay.qrLockToken': ''
        }
      },
      { new: true }
    );

    if (!updatedOrder) {
      throw new Error('Failed to persist Razorpay Order ID under lock.');
    }

    return { isExisting: false, data: formatCheckoutOrderResponse(updatedOrder, keyId) };
  } catch (persistErr) {
    console.error('[CHECKOUT_ORDER_PERSIST_FAILED] Root error:', persistErr);
    await releaseLock();
    throw new OrderPaymentError('Failed to initialize Razorpay checkout order.', {
      statusCode: 500,
      code: 'CHECKOUT_ORDER_PERSIST_FAILED',
      detail: persistErr?.message || String(persistErr)
    });
  }
}

/**
 * Customer submits Razorpay Standard Checkout callback for independent backend verification.
 * Verifies HMAC-SHA256 signature + fetches payment from Razorpay API before confirming order.
 */
async function verifyCheckoutPayment(
  {
    orderId,
    customerId,
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature
  },
  deps = {}
) {
  const OrderModel = deps.OrderModel || Order;
  const UserModel = deps.UserModel || User;
  const PaymentAttemptModel = deps.PaymentAttemptModel || PaymentAttempt;
  const rzp = deps.razorpayService || razorpayService;
  const startSessionFn = deps.startSession || (() => mongoose.startSession());
  const emitPaymentFn = deps.emitOrderPayment || orderEvents.emitOrderPayment;
  const emitCreatedFn = deps.emitOrderCreated || orderEvents.emitOrderCreated;

  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw new OrderPaymentError('Invalid order ID format.', { statusCode: 400, code: 'INVALID_ORDER_ID' });
  }

  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    throw new OrderPaymentError(
      'razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.',
      { statusCode: 400, code: 'MISSING_PAYMENT_PROOF' }
    );
  }

  const order = await OrderModel.findById(orderId);
  if (!order) {
    throw new OrderPaymentError('Order not found.', { statusCode: 404, code: 'ORDER_NOT_FOUND' });
  }

  if (!order.customer || !order.customer.equals(customerId)) {
    throw new OrderPaymentError('Access denied. You can only verify payment for your own order.', {
      statusCode: 403,
      code: 'FORBIDDEN'
    });
  }

  if (order.payment?.method !== 'UPI') {
    throw new OrderPaymentError('Payment verification is only applicable for UPI orders.', {
      statusCode: 400,
      code: 'INVALID_PAYMENT_METHOD'
    });
  }

  if (order.status === 'cancelled') {
    throw new OrderPaymentError('Cannot verify payment for a cancelled order.', {
      statusCode: 400,
      code: 'ORDER_CANCELLED'
    });
  }

  const storedRzpOrderId = order.payment?.razorpay?.razorpayOrderId;
  if (!storedRzpOrderId) {
    throw new OrderPaymentError('No Razorpay Order is associated with this order.', {
      statusCode: 400,
      code: 'RAZORPAY_ORDER_NOT_FOUND'
    });
  }

  if (storedRzpOrderId !== razorpayOrderId) {
    throw new OrderPaymentError('Razorpay Order ID mismatch.', {
      statusCode: 400,
      code: 'RAZORPAY_ORDER_MISMATCH'
    });
  }

  // 1. Verify Razorpay Checkout HMAC-SHA256 signature using server Key Secret
  const sigValid = rzp.verifyCheckoutSignature({
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature
  });
  if (!sigValid) {
    throw new OrderPaymentError('Invalid Razorpay payment signature.', {
      statusCode: 400,
      code: 'INVALID_PAYMENT_SIGNATURE'
    });
  }

  // Idempotent fast return if already verified/paid with this exact payment ID
  if (order.payment?.status === 'paid' && order.payment?.razorpay?.paymentId === razorpayPaymentId) {
    return { alreadyVerified: true, data: formatPaymentStatusResponse(order) };
  }

  // 2. Independently fetch payment from Razorpay API (never trust client callback alone)
  const paymentEntity = await rzp.fetchPayment(razorpayPaymentId);

  if (paymentEntity.order_id && paymentEntity.order_id !== storedRzpOrderId) {
    throw new OrderPaymentError('Payment does not belong to the expected Razorpay Order.', {
      statusCode: 400,
      code: 'PAYMENT_ORDER_MISMATCH'
    });
  }

  const expectedPaise = Math.round(Number(order.totalAmount) * 100);
  if (String(paymentEntity.currency || '').toUpperCase() !== 'INR') {
    throw new OrderPaymentError('Invalid payment currency.', {
      statusCode: 400,
      code: 'CURRENCY_MISMATCH'
    });
  }
  if (Number(paymentEntity.amount) !== expectedPaise) {
    throw new OrderPaymentError('Payment amount does not match persisted order total.', {
      statusCode: 400,
      code: 'AMOUNT_MISMATCH'
    });
  }
  if (paymentEntity.status !== 'captured') {
    throw new OrderPaymentError(
      `Payment is not captured yet (current status: '${paymentEntity.status}').`,
      { statusCode: 400, code: 'PAYMENT_NOT_CAPTURED' }
    );
  }

  // 3. Commit atomically inside MongoDB transaction (with WriteConflict retry)
  return runWithTransactionRetry(async () => {
    let session = null;
    let updatedOrder = null;
    let newlyConfirmed = false;

    try {
      session = await startSessionFn();
      session.startTransaction();

      const txOrder = await OrderModel.findById(orderId).session(session);
      const txAttempt = await PaymentAttemptModel.findOne({ razorpayOrderId: storedRzpOrderId }).session(session);

      if (!txOrder || !txAttempt) {
        throw new OrderPaymentError('Order or payment attempt record missing.', {
          statusCode: 404,
          code: 'PAYMENT_ATTEMPT_NOT_FOUND'
        });
      }

      const res = await confirmVerifiedCheckoutPayment(
        {
          order: txOrder,
          attempt: txAttempt,
          paymentEntity,
          signatureVerified: true,
          session
        },
        { UserModel }
      );

      if (res.outcome !== 'payment_verified_paid' && res.outcome !== 'already_paid') {
        await session.commitTransaction();
        throw new OrderPaymentError(txAttempt.reconciliationNotes || 'Payment verification rejected.', {
          statusCode: 400,
          code: res.outcome.toUpperCase()
        });
      }

      updatedOrder = txOrder;
      newlyConfirmed = res.newlyConfirmed;
      await session.commitTransaction();

      if (newlyConfirmed && typeof emitCreatedFn === 'function') {
        emitCreatedFn(updatedOrder);
      }
      if (!res.duplicate && typeof emitPaymentFn === 'function') {
        emitPaymentFn(updatedOrder);
      }

      return {
        alreadyVerified: Boolean(res.duplicate),
        data: formatPaymentStatusResponse(updatedOrder, txAttempt)
      };
    } catch (err) {
      if (session && session.inTransaction()) {
        await session.abortTransaction().catch(() => { });
      }
      if (isTransactionUnsupportedError(err)) {
        throw new OrderPaymentError(
          'MongoDB replica set transactions are required for atomic payment verification.',
          { statusCode: 503, code: 'MONGODB_TRANSACTIONS_REQUIRED' }
        );
      }
      throw err;
    } finally {
      if (session) {
        await session.endSession().catch(() => { });
      }
    }
  });
}

/**
 * Reconciles pending UPI Checkout orders via Razorpay Orders API.
 */
async function reconcileCheckoutOrderWithRazorpay(order, deps = {}) {
  const rzp = deps.razorpayService || razorpayService;
  const processWebhookFn = deps.processRazorpayWebhook || processRazorpayWebhook;
  const OrderModel = deps.OrderModel || Order;

  const razorpayOrderId = order.payment?.razorpay?.razorpayOrderId;
  if (!razorpayOrderId) return { reconciled: false, order };

  let payments = [];
  try {
    payments = await rzp.fetchRazorpayOrderPayments(razorpayOrderId);
  } catch (err) {
    return { reconciled: false, error: err, order };
  }

  const capturedPayment = payments.find((p) => p && p.status === 'captured') || null;
  if (capturedPayment) {
    const synthesizedPayload = {
      entity: 'event',
      event: 'payment.captured',
      created_at: capturedPayment.created_at || Math.floor(Date.now() / 1000),
      payload: {
        payment: { entity: { ...capturedPayment, order_id: razorpayOrderId } }
      }
    };
    const eventId = `reconcile_order:${razorpayOrderId}:${capturedPayment.id}`;
    await processWebhookFn({ eventId, payload: synthesizedPayload });
    const refreshed = await OrderModel.findById(order._id);
    return { reconciled: true, outcome: 'paid', order: refreshed || order };
  }

  return { reconciled: true, outcome: 'pending', order };
}

/**
 * Reconciles an order's active/expired COD UPI QR fallback against Razorpay APIs.
 */
async function reconcileQrWithRazorpay(order, deps = {}) {
  const rzp = deps.razorpayService || razorpayService;
  const processWebhookFn = deps.processRazorpayWebhook || processRazorpayWebhook;
  const OrderModel = deps.OrderModel || Order;
  const PaymentAttemptModel = deps.PaymentAttemptModel || PaymentAttempt;

  const qrCodeId = order.payment?.razorpay?.qrCodeId;
  if (!qrCodeId) return { reconciled: false, order };

  let qrData = null;
  let qrPayments = [];

  try {
    qrData = await rzp.fetchQrCode(qrCodeId);
    qrPayments = await rzp.fetchQrPayments(qrCodeId);
  } catch (err) {
    return { reconciled: false, error: err, order };
  }

  const capturedPayment =
    qrPayments.find((p) => p && (p.status === 'captured' || p.captured === true)) ||
    qrPayments[0] ||
    null;

  if (capturedPayment && (capturedPayment.status === 'captured' || capturedPayment.captured === true)) {
    const synthesizedPayload = {
      entity: 'event',
      event: 'qr_code.credited',
      created_at: capturedPayment.created_at || Math.floor(Date.now() / 1000),
      payload: {
        payment: { entity: capturedPayment },
        qr_code: { entity: qrData }
      }
    };
    const eventId = `reconcile:${qrCodeId}:${capturedPayment.id}`;
    await processWebhookFn({ eventId, payload: synthesizedPayload });
    const refreshed = await OrderModel.findById(order._id);
    return { reconciled: true, outcome: 'paid', order: refreshed || order };
  }

  const now = new Date();
  const expiresAt = order.payment?.razorpay?.expiresAt ? new Date(order.payment.razorpay.expiresAt) : null;
  const isExpiredByTime = Boolean(expiresAt && expiresAt.getTime() <= now.getTime());
  const isClosedOnRazorpay = qrData?.status === 'closed';

  if ((isExpiredByTime || isClosedOnRazorpay) && order.payment?.status === 'qr_created') {
    const expiredOrder = await OrderModel.findOneAndUpdate(
      { _id: order._id, 'payment.method': 'COD', 'payment.status': 'qr_created' },
      {
        $set: {
          'payment.status': 'expired',
          'payment.razorpay.qrStatus': qrData?.status || 'closed'
        }
      },
      { new: true }
    );
    if (expiredOrder) {
      await PaymentAttemptModel.updateMany(
        { order: order._id, razorpayQrCodeId: qrCodeId, status: { $in: ['created', 'active'] } },
        { $set: { status: 'expired' } }
      );
      return { reconciled: true, outcome: 'expired', order: expiredOrder };
    }
    const latestOrder = await OrderModel.findById(order._id);
    return { reconciled: true, outcome: latestOrder?.payment?.status || 'paid', order: latestOrder || order };
  }

  return { reconciled: true, outcome: 'pending', order };
}

/**
 * Rider generates (or idempotently returns) a single-use fixed-amount UPI QR fallback
 * for an assigned, out_for_delivery COD order.
 */
async function generateCodQrFallback({ orderId, riderId }, deps = {}) {
  const OrderModel = deps.OrderModel || Order;
  const PaymentAttemptModel = deps.PaymentAttemptModel || PaymentAttempt;
  const rzp = deps.razorpayService || razorpayService;

  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw new OrderPaymentError('Invalid order ID format.', { statusCode: 400, code: 'INVALID_ORDER_ID' });
  }

  const order = await OrderModel.findById(orderId);
  if (!order) {
    throw new OrderPaymentError('Order not found.', { statusCode: 404, code: 'ORDER_NOT_FOUND' });
  }

  if (!order.rider || !order.rider.equals(riderId)) {
    throw new OrderPaymentError('Access denied. Order is not assigned to you.', {
      statusCode: 403,
      code: 'RIDER_NOT_ASSIGNED'
    });
  }

  if (order.status === 'cancelled') {
    throw new OrderPaymentError('Cannot generate QR code for a cancelled order.', {
      statusCode: 400,
      code: 'ORDER_CANCELLED'
    });
  }

  if (order.status !== 'out_for_delivery') {
    throw new OrderPaymentError(
      `Cannot generate UPI QR fallback in status '${order.status}'. Order must be 'out_for_delivery'.`,
      { statusCode: 400, code: 'INVALID_ORDER_STATUS' }
    );
  }

  if (order.payment?.method !== 'COD') {
    throw new OrderPaymentError('Delivery UPI QR fallback is only allowed for COD orders.', {
      statusCode: 400,
      code: 'NON_COD_ORDER_REJECTED'
    });
  }

  if (order.payment?.status === 'paid' || order.payment?.status === 'collected') {
    throw new OrderPaymentError('Payment has already been completed or collected for this order.', {
      statusCode: 400,
      code: 'ALREADY_PAID'
    });
  }

  const amountPaise = Math.round(Number(order.totalAmount) * 100);
  if (!Number.isInteger(amountPaise) || amountPaise < 100) {
    throw new OrderPaymentError('Order payable amount must be at least ₹1.00 to generate a UPI QR code.', {
      statusCode: 400,
      code: 'INVALID_ORDER_AMOUNT'
    });
  }

  const now = new Date();
  if (isQrActiveAndUnexpired(order, now)) {
    return { isExisting: true, data: formatQrResponse(order) };
  }

  if (order.payment?.razorpay?.qrCodeId && order.payment?.status === 'qr_created') {
    const rec = await reconcileQrWithRazorpay(order, deps);
    if (rec.order?.payment?.status === 'paid') {
      throw new OrderPaymentError('Payment has already been verified for this order.', {
        statusCode: 400,
        code: 'ALREADY_PAID'
      });
    }
  }

  const lockToken = crypto.randomBytes(12).toString('hex');
  const lockExpiresAt = new Date(Date.now() + LOCK_TTL_MS);

  const lockedOrder = await OrderModel.findOneAndUpdate(
    {
      _id: orderId,
      rider: riderId,
      status: 'out_for_delivery',
      'payment.method': 'COD',
      'payment.status': { $in: ['pending', 'qr_created', 'failed', 'expired'] },
      $and: [
        {
          $or: [
            { 'payment.razorpay.qrLockExpiresAt': { $exists: false } },
            { 'payment.razorpay.qrLockExpiresAt': null },
            { 'payment.razorpay.qrLockExpiresAt': { $lte: now } }
          ]
        },
        {
          $or: [
            { 'payment.status': { $ne: 'qr_created' } },
            { 'payment.razorpay.expiresAt': { $lte: now } },
            { 'payment.razorpay.expiresAt': null }
          ]
        }
      ]
    },
    {
      $set: {
        'payment.razorpay.qrLockToken': lockToken,
        'payment.razorpay.qrLockExpiresAt': lockExpiresAt
      }
    },
    { new: true }
  );

  if (!lockedOrder) {
    const latest = await OrderModel.findById(orderId);
    if (latest && isQrActiveAndUnexpired(latest, new Date())) {
      return { isExisting: true, data: formatQrResponse(latest) };
    }
    if (latest && (latest.payment?.status === 'paid' || latest.payment?.status === 'collected')) {
      throw new OrderPaymentError('Payment has already been completed for this order.', {
        statusCode: 400,
        code: 'ALREADY_PAID'
      });
    }
    throw new OrderPaymentError('UPI QR generation is already in progress. Please wait a moment and try again.', {
      statusCode: 409,
      code: 'QR_GENERATION_IN_PROGRESS'
    });
  }

  const releaseLock = async () => {
    await OrderModel.updateOne(
      { _id: orderId, 'payment.razorpay.qrLockToken': lockToken },
      {
        $unset: { 'payment.razorpay.qrLockToken': '' },
        $set: { 'payment.razorpay.qrLockExpiresAt': null }
      }
    ).catch(() => { });
  };

  let qrResult;
  try {
    qrResult = await rzp.createUpiQrCode({
      amountPaise,
      name: `JesFi #${order._id.toString().slice(-6).toUpperCase()}`,
      description: `JesFi COD QR Order ${order._id.toString()}`,
      notes: {
        orderId: order._id.toString(),
        customerId: order.customer.toString(),
        riderId: riderId.toString()
      },
      closeBySeconds: QR_DEFAULT_EXPIRY_SECONDS
    });
  } catch (rzpErr) {
    await releaseLock();
    throw rzpErr;
  }

  try {
    await PaymentAttemptModel.updateMany(
      { order: order._id, flowType: 'COD_QR_FALLBACK', status: { $in: ['created', 'active'] } },
      { $set: { status: 'expired', reconciliationNotes: 'Replaced by new QR generation.' } }
    );

    await PaymentAttemptModel.create({
      order: order._id,
      customer: order.customer,
      rider: riderId,
      flowType: 'COD_QR_FALLBACK',
      razorpayQrCodeId: qrResult.qrCodeId,
      amountPaise: qrResult.amountPaise,
      currency: 'INR',
      status: 'active',
      expiresAt: qrResult.expiresAt,
      requiresRefund: false
    });

    const updatedOrder = await OrderModel.findOneAndUpdate(
      { _id: orderId, 'payment.razorpay.qrLockToken': lockToken },
      {
        $set: {
          'payment.status': 'qr_created',
          'payment.razorpay.qrCodeId': qrResult.qrCodeId,
          'payment.razorpay.qrImageUrl': qrResult.qrImageUrl,
          'payment.razorpay.qrShortUrl': qrResult.qrShortUrl,
          'payment.razorpay.qrStatus': qrResult.qrStatus,
          'payment.razorpay.expiresAt': qrResult.expiresAt,
          'payment.razorpay.amountPaise': qrResult.amountPaise,
          'payment.razorpay.paidAt': null,
          'payment.razorpay.qrLockExpiresAt': null
        },
        $unset: {
          'payment.razorpay.qrLockToken': '',
          'payment.razorpay.paymentId': ''
        }
      },
      { new: true }
    );

    if (!updatedOrder) {
      throw new Error('Failed to persist QR metadata under lock.');
    }

    return { isExisting: false, data: formatQrResponse(updatedOrder) };
  } catch (persistErr) {
    let cleanupError = null;
    try {
      await rzp.closeQrCode(qrResult.qrCodeId);
    } catch (closeErr) {
      cleanupError = closeErr?.message || 'Unknown close error';
      console.error(`[OrderPayment] Failed to close orphan Razorpay QR '${qrResult.qrCodeId}':`, cleanupError);
    }

    await PaymentAttemptModel.updateOne(
      { razorpayQrCodeId: qrResult.qrCodeId },
      {
        $set: {
          status: 'closed',
          reconciliationNotes: cleanupError
            ? `DB persistence failed; orphan QR close failed: ${cleanupError}`
            : 'DB persistence failed; orphan QR closed on Razorpay.'
        }
      }
    ).catch(() => { });

    await releaseLock();
    throw new OrderPaymentError('Failed to save generated UPI QR code. Please try again.', {
      statusCode: 500,
      code: 'QR_PERSISTENCE_FAILED'
    });
  }
}

/**
 * Fetches and reconciles order payment status for authorized customer, assigned rider, or super_admin.
 */
async function getOrderPaymentStatus({ orderId, requester }, deps = {}) {
  const OrderModel = deps.OrderModel || Order;
  const PaymentAttemptModel = deps.PaymentAttemptModel || PaymentAttempt;

  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw new OrderPaymentError('Invalid order ID format.', { statusCode: 400, code: 'INVALID_ORDER_ID' });
  }

  let order = await OrderModel.findById(orderId);
  if (!order) {
    throw new OrderPaymentError('Order not found.', { statusCode: 404, code: 'ORDER_NOT_FOUND' });
  }

  const role = requester?.role;
  const userId = requester?._id;
  const isOwner = role === 'customer' && order.customer && order.customer.equals(userId);
  const isAssignedRider = role === 'rider' && order.rider && order.rider.equals(userId);
  const isAdmin = role === 'super_admin';

  if (!isOwner && !isAssignedRider && !isAdmin) {
    throw new OrderPaymentError('Access denied. You are not authorized to view payment status for this order.', {
      statusCode: 403,
      code: 'FORBIDDEN'
    });
  }

  const needsCheckoutReconcile =
    order.payment?.method === 'UPI' &&
    order.payment?.razorpay?.razorpayOrderId &&
    ['pending', 'failed'].includes(order.payment?.status);
  const needsQrReconcile =
    order.payment?.method === 'COD' &&
    order.payment?.razorpay?.qrCodeId &&
    ['qr_created', 'expired'].includes(order.payment?.status);

  if (needsCheckoutReconcile || needsQrReconcile) {
    const reconcileKey = `${order._id.toString()}:${needsCheckoutReconcile ? 'upi' : 'qr'}`;
    const hasCustomDeps = Boolean(deps.razorpayService);
    const lastReconciled = recentStatusReconcileAt.get(reconcileKey) || 0;
    const withinCooldown = !hasCustomDeps && (Date.now() - lastReconciled < STATUS_RECONCILE_COOLDOWN_MS);
    if (!withinCooldown) {
      let reconcilePromise = inFlightStatusReconcile.get(reconcileKey);
      if (!reconcilePromise) {
        reconcilePromise = (async () => {
          const rec = needsCheckoutReconcile
            ? await reconcileCheckoutOrderWithRazorpay(order, deps)
            : await reconcileQrWithRazorpay(order, deps);
          recentStatusReconcileAt.set(reconcileKey, Date.now());
          if (recentStatusReconcileAt.size > 500) {
            const oldestKey = recentStatusReconcileAt.keys().next().value;
            if (oldestKey !== undefined) recentStatusReconcileAt.delete(oldestKey);
          }
          return rec.order || order;
        })().finally(() => {
          inFlightStatusReconcile.delete(reconcileKey);
        });
        inFlightStatusReconcile.set(reconcileKey, reconcilePromise);
      }
      order = await reconcilePromise;
    }
  }

  let latestAttempt = null;
  if (typeof PaymentAttemptModel.findOne === 'function') {
    const q = PaymentAttemptModel.findOne({ order: order._id });
    if (q && typeof q.sort === 'function') {
      latestAttempt = await q.sort({ createdAt: -1 });
    } else if (q && typeof q.session === 'function') {
      latestAttempt = await q.session(null);
    }
  }

  return formatPaymentStatusResponse(order, latestAttempt);
}

module.exports = {
  OrderPaymentError,
  createCheckoutRazorpayOrder,
  verifyCheckoutPayment,
  generateCodQrFallback,
  getOrderPaymentStatus,
  reconcileCheckoutOrderWithRazorpay,
  reconcileQrWithRazorpay,
  formatCheckoutOrderResponse,
  formatQrResponse,
  formatPaymentStatusResponse
};

