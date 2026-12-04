const express = require('express');
const razorpayService = require('../services/razorpayService');
const { resolveWebhookEventId, processRazorpayWebhook } = require('../services/razorpayWebhookProcessor');

/**
 * Creates the Razorpay webhook router.
 * Accepts optional dependency overrides for isolated unit/integration testing.
 */
function createWebhooksRouter(deps = {}) {
  const router = express.Router();
  const verifySigFn = deps.verifyWebhookSignature || razorpayService.verifyWebhookSignature;
  const processFn = deps.processRazorpayWebhook || processRazorpayWebhook;

  /**
   * POST /api/webhooks/razorpay
   * Public Razorpay webhook receiver (no user JWT).
   * Must be mounted with express.raw({ type: 'application/json' }) before express.json().
   */
  router.post(
    '/razorpay',
    express.raw({ type: 'application/json', limit: '1mb' }),
    async (req, res) => {
      try {
        const rawBody = req.body;
        if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
          return res.status(400).json({
            success: false,
            message: 'Missing raw webhook request body.'
          });
        }

        const signature = req.headers['x-razorpay-signature'];
        if (!signature || typeof signature !== 'string') {
          return res.status(400).json({
            success: false,
            message: 'Missing X-Razorpay-Signature header.'
          });
        }

        let isValid = false;
        try {
          isValid = verifySigFn(rawBody, signature);
        } catch (sigErr) {
          if (sigErr?.statusCode === 503) {
            return res.status(503).json({
              success: false,
              message: sigErr.message
            });
          }
          return res.status(400).json({
            success: false,
            message: 'Webhook signature verification failed.'
          });
        }

        if (!isValid) {
          return res.status(400).json({
            success: false,
            message: 'Invalid Razorpay webhook signature.'
          });
        }

        let payload;
        try {
          payload = JSON.parse(rawBody.toString('utf8'));
        } catch {
          return res.status(400).json({
            success: false,
            message: 'Malformed JSON in Razorpay webhook body.'
          });
        }

        const eventId = resolveWebhookEventId(req.headers, payload);
        const result = await processFn({ eventId, payload });

        return res.status(result?.statusCode || 200).json({
          success: true,
          ...result
        });
      } catch (err) {
        const statusCode = err?.statusCode === 503 ? 503 : 500;
        console.error('[RazorpayWebhook] Processing error:', err?.message || 'Unknown error');
        return res.status(statusCode).json({
          success: false,
          message: statusCode === 503 ? err.message : 'Failed to process Razorpay webhook.'
        });
      }
    }
  );

  return router;
}

module.exports = createWebhooksRouter();
module.exports.createWebhooksRouter = createWebhooksRouter;
