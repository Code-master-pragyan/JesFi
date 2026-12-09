const mongoose = require('mongoose');
const Order = require('../models/Order');
const User = require('../models/User');
const PaymentAttempt = require('../models/PaymentAttempt');
const WebhookEvent = require('../models/WebhookEvent');
const orderEvents = require('./orderEvents');
const { runWithTransactionRetry } = require('../utils/transactionRetry');

function isTransactionUnsupportedError(err) {
  const msg = String(err?.message || '');
  return (
    err?.code === 20 ||
    err?.codeName === 'IllegalOperation' ||
    msg.includes('Transaction numbers are only allowed on a replica set member or mongos') ||
    msg.includes('does not support transactions')
  );
}

function resolveWebhookEventId(headers = {}, payload = {}) {
  const headerId = headers['x-razorpay-event-id'] || headers['X-Razorpay-Event-Id'];
  if (headerId && typeof headerId === 'string' && headerId.trim()) {
    return headerId.trim();
  }
  const event = payload?.event || 'unknown';
  const qrId = payload?.payload?.qr_code?.entity?.id || '';
  const rzpOrderId = payload?.payload?.order?.entity?.id || payload?.payload?.payment?.entity?.order_id || '';
  const payId = payload?.payload?.payment?.entity?.id || '';
  const createdAt = payload?.created_at || '';
  return `derived:${event}:${qrId || rzpOrderId}:${payId}:${createdAt}`;
}

/**
 * Shared transactional helper to apply verified Standard Checkout payment
 * (used by both webhook processor and client verify-payment endpoint).
 */
async function confirmVerifiedCheckoutPayment(
  {
    order,
    attempt,
    paymentEntity,
    signatureVerified = false,
    session
  },
  deps = {}
) {
  const UserModel = deps.UserModel || User;
  const paidAmountPaise = Number(paymentEntity.amount);
  const expectedOrderPaise = Math.round(Number(order.totalAmount) * 100);
  const currency = String(paymentEntity.currency || '').toUpperCase();
  const isCaptured = paymentEntity.status === 'captured' || paymentEntity.captured === true;
  const paymentId = paymentEntity.id;

  const isExpiredCheckout =
    order.status === 'awaiting_payment' &&
    order.paymentExpiresAt &&
    new Date(order.paymentExpiresAt).getTime() <= Date.now();

  if (order.status === 'cancelled' || isExpiredCheckout) {
    const reason =
      order.status === 'cancelled'
        ? `Late payment '${paymentId}' captured for already-cancelled order.`
        : `Late payment '${paymentId}' captured after 15-minute checkout expiry.`;

    attempt.status = 'failed';
    attempt.razorpayPaymentId = paymentId;
    attempt.requiresRefund = true;
    attempt.reconciliationNotes = reason;
    await attempt.save({ session });

    if (order.payment) {
      if (!order.payment.refundStatus || order.payment.refundStatus === 'none') {
        order.payment.refundStatus = 'pending_manual';
        order.payment.refundReason = reason;
        order.payment.refundFlaggedAt = new Date();
      }
      order.payment.razorpay = {
        ...(order.payment.razorpay?.toObject ? order.payment.razorpay.toObject() : (order.payment.razorpay || {})),
        paymentId,
        amountPaise: Number.isInteger(paidAmountPaise) ? paidAmountPaise : attempt.amountPaise
      };
      await order.save({ session });
    }

    return {
      outcome: order.status === 'cancelled' ? 'cancelled_order_requires_refund' : 'expired_order_requires_refund',
      newlyConfirmed: false
    };
  }

  if (order.payment?.status === 'paid') {
    if (signatureVerified && !order.payment?.razorpay?.signatureVerified) {
      order.payment.razorpay.signatureVerified = true;
      await order.save({ session });
    }
    return { outcome: 'already_paid', duplicate: true, newlyConfirmed: false };
  }

  if (currency !== 'INR') {
    attempt.status = 'failed';
    attempt.requiresRefund = true;
    attempt.reconciliationNotes = `Currency mismatch: expected INR, received '${currency}'.`;
    await attempt.save({ session });
    return { outcome: 'currency_mismatch', newlyConfirmed: false };
  }

  if (!Number.isInteger(paidAmountPaise) || paidAmountPaise !== attempt.amountPaise || paidAmountPaise !== expectedOrderPaise) {
    attempt.status = 'failed';
    attempt.requiresRefund = true;
    attempt.reconciliationNotes = `Amount mismatch: expected ${expectedOrderPaise} paise (attempt ${attempt.amountPaise}), received ${paidAmountPaise} paise.`;
    await attempt.save({ session });
    return { outcome: 'amount_mismatch', newlyConfirmed: false };
  }

  if (!isCaptured) {
    attempt.status = 'failed';
    attempt.reconciliationNotes = `Payment '${paymentId}' not captured (status='${paymentEntity.status}').`;
    await attempt.save({ session });
    return { outcome: 'payment_not_captured', newlyConfirmed: false };
  }

  const paidAt = typeof paymentEntity.created_at === 'number'
    ? new Date(paymentEntity.created_at * 1000)
    : new Date();

  attempt.status = 'paid';
  attempt.razorpayPaymentId = paymentId;
  attempt.paidAt = paidAt;
  attempt.requiresRefund = false;
  await attempt.save({ session });

  order.payment.method = 'UPI';
  order.payment.status = 'paid';
  order.payment.depositStatus = 'not_applicable';
  order.payment.razorpay = {
    ...(order.payment.razorpay?.toObject ? order.payment.razorpay.toObject() : (order.payment.razorpay || {})),
    razorpayOrderId: attempt.razorpayOrderId || order.payment.razorpay?.razorpayOrderId,
    paymentId,
    amountPaise: paidAmountPaise,
    paidAt,
    signatureVerified: Boolean(signatureVerified || order.payment.razorpay?.signatureVerified)
  };

  let newlyConfirmed = false;
  if (order.status === 'awaiting_payment') {
    order.status = 'pending';
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status: 'pending',
      at: new Date(),
      actor: order.customer
    });
    if (order.coinsEarned > 0 && !order.coinsCredited) {
      await UserModel.findByIdAndUpdate(
        order.customer,
        { $inc: { coins: order.coinsEarned } },
        { session }
      );
      order.coinsCredited = true;
    }
    newlyConfirmed = true;
  }

  await order.save({ session });
  return { outcome: 'payment_verified_paid', duplicate: false, newlyConfirmed };
}

/**
 * Processes verified Razorpay webhook events inside a MongoDB ACID transaction.
 * Supports:
 *   - Standard Checkout: payment.captured, order.paid
 *   - COD QR Fallback: qr_code.created, qr_code.credited, qr_code.closed
 */
async function processRazorpayWebhook(
  { eventId, payload },
  deps = {}
) {
  const OrderModel = deps.OrderModel || Order;
  const UserModel = deps.UserModel || User;
  const PaymentAttemptModel = deps.PaymentAttemptModel || PaymentAttempt;
  const WebhookEventModel = deps.WebhookEventModel || WebhookEvent;
  const startSessionFn = deps.startSession || (() => mongoose.startSession());
  const emitPaymentFn = deps.emitOrderPayment || orderEvents.emitOrderPayment;
  const emitCreatedFn = deps.emitOrderCreated || orderEvents.emitOrderCreated;

  const eventType = payload?.event || 'unknown';
  const paymentEntity = payload?.payload?.payment?.entity || null;
  const orderEntity = payload?.payload?.order?.entity || null;
  const qrEntity = payload?.payload?.qr_code?.entity || null;
  const qrCodeId = qrEntity?.id || undefined;
  const paymentId = paymentEntity?.id || undefined;

  return runWithTransactionRetry(async () => {
    let session = null;
    let orderToEmitPayment = null;
    let orderToEmitCreated = null;
    let resultPayload = null;

    try {
      session = await startSessionFn();
      session.startTransaction();

    // 1. Atomic Idempotency Gate via unique razorpayEventId index
    let webhookDoc;
    try {
      const created = await WebhookEventModel.create(
        [
          {
            razorpayEventId: eventId,
            eventType,
            relatedPaymentId: paymentId,
            relatedQrCodeId: qrCodeId,
            processingStatus: 'received',
            receivedAt: new Date()
          }
        ],
        { session }
      );
      webhookDoc = created[0];
    } catch (createErr) {
      if (createErr?.code === 11000) {
        await session.abortTransaction();
        return { statusCode: 200, duplicate: true, outcome: 'duplicate_event', eventId };
      }
      throw createErr;
    }

    // 2. Dispatch Standard Checkout Events: payment.captured & order.paid
    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
      if (!paymentId || !razorpayOrderId) {
        webhookDoc.processingStatus = 'failed';
        webhookDoc.errorMessage = `Missing payment.entity.id or order_id in ${eventType} payload.`;
        webhookDoc.processedAt = new Date();
        await webhookDoc.save({ session });
        resultPayload = { statusCode: 200, duplicate: false, outcome: 'invalid_payload', eventId };
      } else {
        const existingPaidAttempt = await PaymentAttemptModel.findOne({ razorpayPaymentId: paymentId }).session(session);
        if (existingPaidAttempt) {
          webhookDoc.processingStatus = 'ignored';
          webhookDoc.errorMessage = `Duplicate paymentId '${paymentId}' already processed.`;
          webhookDoc.processedAt = new Date();
          await webhookDoc.save({ session });
          resultPayload = { statusCode: 200, duplicate: true, outcome: 'duplicate_payment_id', eventId };
        } else {
          const attempt = await PaymentAttemptModel.findOne({ razorpayOrderId }).session(session);
          if (!attempt) {
            webhookDoc.processingStatus = 'ignored';
            webhookDoc.errorMessage = `Unknown Razorpay order ID '${razorpayOrderId}'.`;
            webhookDoc.processedAt = new Date();
            await webhookDoc.save({ session });
            resultPayload = { statusCode: 200, duplicate: false, outcome: 'unknown_razorpay_order', eventId };
          } else {
            const order = await OrderModel.findById(attempt.order).session(session);
            if (!order) {
              attempt.status = 'failed';
              attempt.requiresRefund = true;
              attempt.reconciliationNotes = `Associated order '${attempt.order}' not found for payment '${paymentId}'.`;
              await attempt.save({ session });

              webhookDoc.processingStatus = 'failed';
              webhookDoc.errorMessage = attempt.reconciliationNotes;
              webhookDoc.processedAt = new Date();
              await webhookDoc.save({ session });
              resultPayload = { statusCode: 200, duplicate: false, outcome: 'order_not_found', eventId };
            } else if (order.payment?.razorpay?.razorpayOrderId !== razorpayOrderId) {
              attempt.status = 'failed';
              attempt.requiresRefund = true;
              attempt.reconciliationNotes = `Razorpay order ID '${razorpayOrderId}' does not match order's stored ID '${order.payment?.razorpay?.razorpayOrderId || 'none'}'.`;
              await attempt.save({ session });

              webhookDoc.processingStatus = 'processed';
              webhookDoc.errorMessage = attempt.reconciliationNotes;
              webhookDoc.processedAt = new Date();
              await webhookDoc.save({ session });
              resultPayload = { statusCode: 200, duplicate: false, outcome: 'razorpay_order_mismatch', eventId };
            } else {
              const confirmRes = await confirmVerifiedCheckoutPayment(
                { order, attempt, paymentEntity, signatureVerified: false, session },
                { UserModel }
              );

              webhookDoc.processingStatus = confirmRes.duplicate ? 'ignored' : 'processed';
              if (confirmRes.outcome !== 'payment_verified_paid') {
                webhookDoc.errorMessage = attempt.reconciliationNotes || `Outcome: ${confirmRes.outcome}`;
              }
              webhookDoc.processedAt = new Date();
              await webhookDoc.save({ session });

              if (confirmRes.outcome === 'payment_verified_paid') {
                orderToEmitPayment = order;
                if (confirmRes.newlyConfirmed) {
                  orderToEmitCreated = order;
                }
              }

              resultPayload = {
                statusCode: 200,
                duplicate: Boolean(confirmRes.duplicate),
                outcome: confirmRes.outcome,
                eventId,
                orderId: order._id.toString()
              };
            }
          }
        }
      }
    } else if (eventType === 'qr_code.created') {
      if (qrCodeId) {
        const attempt = await PaymentAttemptModel.findOne({ razorpayQrCodeId: qrCodeId }).session(session);
        if (attempt && attempt.status === 'created') {
          attempt.status = 'active';
          await attempt.save({ session });
        }
        const order = attempt ? await OrderModel.findById(attempt.order).session(session) : null;
        if (order && order.payment?.razorpay?.qrCodeId === qrCodeId) {
          order.payment.razorpay.qrStatus = qrEntity?.status || 'active';
          await order.save({ session });
        }
      }
      webhookDoc.processingStatus = 'processed';
      webhookDoc.processedAt = new Date();
      await webhookDoc.save({ session });
      resultPayload = { statusCode: 200, duplicate: false, outcome: 'qr_created_synced', eventId };
    } else if (eventType === 'qr_code.closed') {
      if (qrCodeId) {
        const attempt = await PaymentAttemptModel.findOne({ razorpayQrCodeId: qrCodeId }).session(session);
        if (attempt && ['created', 'active'].includes(attempt.status)) {
          const closeReason = qrEntity?.close_reason || '';
          attempt.status = closeReason === 'on_demand' ? 'closed' : 'expired';
          await attempt.save({ session });
        }
        const order = attempt ? await OrderModel.findById(attempt.order).session(session) : null;
        if (order && order.payment?.razorpay?.qrCodeId === qrCodeId) {
          order.payment.razorpay.qrStatus = qrEntity?.status || 'closed';
          if (order.payment.status === 'qr_created') {
            order.payment.status = 'expired';
          }
          await order.save({ session });
        }
      }
      webhookDoc.processingStatus = 'processed';
      webhookDoc.processedAt = new Date();
      await webhookDoc.save({ session });
      resultPayload = { statusCode: 200, duplicate: false, outcome: 'qr_closed_synced', eventId };
    } else if (eventType === 'qr_code.credited') {
      if (!qrCodeId || !paymentId) {
        webhookDoc.processingStatus = 'failed';
        webhookDoc.errorMessage = 'Missing qr_code.entity.id or payment.entity.id in qr_code.credited payload.';
        webhookDoc.processedAt = new Date();
        await webhookDoc.save({ session });
        resultPayload = { statusCode: 200, duplicate: false, outcome: 'invalid_payload', eventId };
      } else {
        const existingPaidAttempt = await PaymentAttemptModel.findOne({ razorpayPaymentId: paymentId }).session(session);
        if (existingPaidAttempt) {
          webhookDoc.processingStatus = 'ignored';
          webhookDoc.errorMessage = `Duplicate paymentId '${paymentId}' already processed.`;
          webhookDoc.processedAt = new Date();
          await webhookDoc.save({ session });
          await session.commitTransaction();
          return { statusCode: 200, duplicate: true, outcome: 'duplicate_payment_id', eventId };
        }

        const attempt = await PaymentAttemptModel.findOne({ razorpayQrCodeId: qrCodeId }).session(session);
        if (!attempt) {
          webhookDoc.processingStatus = 'ignored';
          webhookDoc.errorMessage = `Unknown QR code ID '${qrCodeId}'.`;
          webhookDoc.processedAt = new Date();
          await webhookDoc.save({ session });
          resultPayload = { statusCode: 200, duplicate: false, outcome: 'unknown_qr_code', eventId };
        } else {
          const order = await OrderModel.findById(attempt.order).session(session);
          if (!order) {
            attempt.status = 'failed';
            attempt.requiresRefund = true;
            attempt.reconciliationNotes = `Associated order '${attempt.order}' not found for payment '${paymentId}'.`;
            await attempt.save({ session });

            webhookDoc.processingStatus = 'failed';
            webhookDoc.errorMessage = attempt.reconciliationNotes;
            webhookDoc.processedAt = new Date();
            await webhookDoc.save({ session });
            resultPayload = { statusCode: 200, duplicate: false, outcome: 'order_not_found', eventId };
          } else if (order.payment?.razorpay?.qrCodeId !== qrCodeId) {
            attempt.status = 'failed';
            attempt.requiresRefund = true;
            attempt.reconciliationNotes = `QR code '${qrCodeId}' does not match order's stored QR '${order.payment?.razorpay?.qrCodeId || 'none'}'.`;
            await attempt.save({ session });

            webhookDoc.processingStatus = 'processed';
            webhookDoc.errorMessage = attempt.reconciliationNotes;
            webhookDoc.processedAt = new Date();
            await webhookDoc.save({ session });
            resultPayload = { statusCode: 200, duplicate: false, outcome: 'qr_order_mismatch', eventId };
          } else if (order.status === 'cancelled') {
            const reason = `Payment '${paymentId}' received for already-cancelled order.`;
            attempt.status = 'failed';
            attempt.razorpayPaymentId = paymentId;
            attempt.requiresRefund = true;
            attempt.reconciliationNotes = reason;
            await attempt.save({ session });

            if (order.payment && (!order.payment.refundStatus || order.payment.refundStatus === 'none')) {
              order.payment.refundStatus = 'pending_manual';
              order.payment.refundReason = reason;
              order.payment.refundFlaggedAt = new Date();
              order.payment.razorpay = {
                ...(order.payment.razorpay?.toObject ? order.payment.razorpay.toObject() : (order.payment.razorpay || {})),
                paymentId,
                amountPaise: Number(paymentEntity.amount) || attempt.amountPaise
              };
              await order.save({ session });
            }

            webhookDoc.processingStatus = 'processed';
            webhookDoc.errorMessage = attempt.reconciliationNotes;
            webhookDoc.processedAt = new Date();
            await webhookDoc.save({ session });
            resultPayload = { statusCode: 200, duplicate: false, outcome: 'cancelled_order_requires_refund', eventId };
          } else if (order.payment?.status === 'paid' || order.payment?.status === 'collected') {
            if (order.payment?.status === 'collected') {
              const reason = `UPI QR payment '${paymentId}' arrived after COD cash collection.`;
              attempt.requiresRefund = true;
              attempt.reconciliationNotes = reason;
              await attempt.save({ session });
              if (!order.payment.refundStatus || order.payment.refundStatus === 'none') {
                order.payment.refundStatus = 'pending_manual';
                order.payment.refundReason = reason;
                order.payment.refundFlaggedAt = new Date();
                await order.save({ session });
              }
            }
            webhookDoc.processingStatus = 'ignored';
            webhookDoc.errorMessage = `Order already in payment status '${order.payment.status}'.`;
            webhookDoc.processedAt = new Date();
            await webhookDoc.save({ session });
            resultPayload = { statusCode: 200, duplicate: true, outcome: 'already_settled', eventId };
          } else {
            const paidAmountPaise = Number(paymentEntity.amount);
            const expectedOrderPaise = Math.round(Number(order.totalAmount) * 100);
            const currency = String(paymentEntity.currency || '').toUpperCase();
            const isCaptured = paymentEntity.status === 'captured' || paymentEntity.captured === true;

            if (currency !== 'INR') {
              attempt.status = 'failed';
              attempt.requiresRefund = true;
              attempt.reconciliationNotes = `Currency mismatch: expected INR, received '${currency}'.`;
              await attempt.save({ session });

              webhookDoc.processingStatus = 'processed';
              webhookDoc.errorMessage = attempt.reconciliationNotes;
              webhookDoc.processedAt = new Date();
              await webhookDoc.save({ session });
              resultPayload = { statusCode: 200, duplicate: false, outcome: 'currency_mismatch', eventId };
            } else if (!Number.isInteger(paidAmountPaise) || paidAmountPaise !== attempt.amountPaise || paidAmountPaise !== expectedOrderPaise) {
              attempt.status = 'failed';
              attempt.requiresRefund = true;
              attempt.reconciliationNotes = `Amount mismatch: expected ${expectedOrderPaise} paise (attempt ${attempt.amountPaise}), received ${paidAmountPaise} paise.`;
              await attempt.save({ session });

              webhookDoc.processingStatus = 'processed';
              webhookDoc.errorMessage = attempt.reconciliationNotes;
              webhookDoc.processedAt = new Date();
              await webhookDoc.save({ session });
              resultPayload = { statusCode: 200, duplicate: false, outcome: 'amount_mismatch', eventId };
            } else if (!isCaptured) {
              attempt.status = 'failed';
              attempt.reconciliationNotes = `Payment '${paymentId}' not captured (status='${paymentEntity.status}').`;
              await attempt.save({ session });

              webhookDoc.processingStatus = 'processed';
              webhookDoc.errorMessage = attempt.reconciliationNotes;
              webhookDoc.processedAt = new Date();
              await webhookDoc.save({ session });
              resultPayload = { statusCode: 200, duplicate: false, outcome: 'payment_not_captured', eventId };
            } else {
              const paidAt = typeof paymentEntity.created_at === 'number'
                ? new Date(paymentEntity.created_at * 1000)
                : new Date();

              attempt.status = 'paid';
              attempt.razorpayPaymentId = paymentId;
              attempt.paidAt = paidAt;
              attempt.requiresRefund = false;
              await attempt.save({ session });

              // Preserve COD method when paid via COD QR fallback; set depositStatus to not_applicable
              order.payment.status = 'paid';
              order.payment.depositStatus = 'not_applicable';
              order.payment.razorpay = {
                ...(order.payment.razorpay?.toObject ? order.payment.razorpay.toObject() : (order.payment.razorpay || {})),
                qrCodeId,
                qrStatus: qrEntity?.status || 'closed',
                paymentId,
                amountPaise: paidAmountPaise,
                paidAt
              };
              await order.save({ session });

              webhookDoc.processingStatus = 'processed';
              webhookDoc.processedAt = new Date();
              await webhookDoc.save({ session });

              orderToEmitPayment = order;
              resultPayload = { statusCode: 200, duplicate: false, outcome: 'payment_verified_paid', eventId, orderId: order._id.toString() };
            }
          }
        }
      }
    } else {
      webhookDoc.processingStatus = 'ignored';
      webhookDoc.errorMessage = `Unhandled event type '${eventType}'.`;
      webhookDoc.processedAt = new Date();
      await webhookDoc.save({ session });
      resultPayload = { statusCode: 200, duplicate: false, outcome: 'ignored_event_type', eventId };
    }

    await session.commitTransaction();

    if (orderToEmitCreated && typeof emitCreatedFn === 'function') {
      emitCreatedFn(orderToEmitCreated);
    }
    if (orderToEmitPayment && typeof emitPaymentFn === 'function') {
      emitPaymentFn(orderToEmitPayment);
    }

    return resultPayload;
  } catch (err) {
    if (session && session.inTransaction()) {
      await session.abortTransaction().catch(() => {});
    }
    if (isTransactionUnsupportedError(err)) {
      const txErr = new Error('MongoDB replica set transactions are required for atomic payment webhook processing.');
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
  });
}

module.exports = {
  resolveWebhookEventId,
  confirmVerifiedCheckoutPayment,
  processRazorpayWebhook,
  isTransactionUnsupportedError
};
