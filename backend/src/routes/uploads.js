const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { auth, allow } = require('../middleware');
const { singleImage } = require('../middleware/upload');
const { uploadImageBuffer, isConfigured } = require('../services/cloudinary');
const Shop = require('../models/Shop');

const MAX_CONCURRENT_SLIP_UPLOADS = Number(process.env.MAX_CONCURRENT_SLIP_UPLOADS) > 0
  ? Number(process.env.MAX_CONCURRENT_SLIP_UPLOADS)
  : 6;
let activeSlipUploads = 0;

const slipUploadLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?._id ? `slip_up:${req.user._id}` : (req.ip || 'unknown')),
  message: { message: 'Too many slip image uploads. Please wait a moment and try again.' }
});

/**
 * Guard to verify Cloudinary is configured before attempting upload
 */
function requireCloudinaryConfig(req, res, next) {
  if (!isConfigured()) {
    return res.status(503).json({
      message: 'Media storage service is not configured. Cloudinary credentials are required.'
    });
  }
  next();
}

/**
 * POST /api/uploads/slip
 * Uploads a customer's physical grocery list photo to Cloudinary.
 * Access: Authenticated Customer only.
 * Output: secure_url, public_id (Does NOT create a ShoppingSlip record).
 */
router.post(
  '/slip',
  auth,
  allow('customer'),
  slipUploadLimiter,
  requireCloudinaryConfig,
  singleImage('image'),
  async (req, res) => {
    if (activeSlipUploads >= MAX_CONCURRENT_SLIP_UPLOADS) {
      res.set('Retry-After', '2');
      return res.status(503).json({
        message: 'Upload server is temporarily busy. Please retry in a few seconds.'
      });
    }
    activeSlipUploads += 1;
    try {
      const result = await uploadImageBuffer(req.file.buffer, {
        folder: 'jesfi/shopping-slips'
      });

      res.status(201).json({
        message: 'Shopping slip image uploaded successfully.',
        secure_url: result.secure_url,
        public_id: result.public_id,
        format: result.format,
        bytes: result.bytes
      });
    } catch (err) {
      if (err.code === 'CLOUDINARY_UPLOAD_ERROR') {
        return res.status(502).json({
          message: 'Cloudinary media upload failed. Please try again.'
        });
      }
      res.status(500).json({
        message: 'Internal error during shopping slip upload.',
        error: err.message
      });
    } finally {
      activeSlipUploads = Math.max(0, activeSlipUploads - 1);
    }
  }
);

/**
 * POST /api/uploads/shop
 * Uploads a shop storefront photo to Cloudinary.
 * Access: Super Admin or Shop Manager.
 */
router.post(
  '/shop',
  auth,
  allow('super_admin', 'shop_manager'),
  requireCloudinaryConfig,
  singleImage('image'),
  async (req, res) => {
    try {
      const result = await uploadImageBuffer(req.file.buffer, {
        folder: 'jesfi/shops'
      });

      res.status(201).json({
        message: 'Shop photo uploaded successfully.',
        secure_url: result.secure_url,
        public_id: result.public_id,
        format: result.format,
        bytes: result.bytes
      });
    } catch (err) {
      if (err.code === 'CLOUDINARY_UPLOAD_ERROR') {
        return res.status(502).json({
          message: 'Cloudinary media upload failed. Please try again.'
        });
      }
      res.status(500).json({
        message: 'Internal error during shop photo upload.',
        error: err.message
      });
    }
  }
);

/**
 * POST /api/uploads/product
 * Uploads a catalog product image to Cloudinary.
 * Access: Super Admin or Shop Manager.
 * Ownership:
 *   - Super Admin: May upload for any shop or global catalog.
 *   - Shop Manager: Strictly bound to their assigned req.user.shop context.
 *     Client-supplied shop IDs in request body are rejected if they contradict req.user.shop.
 */
router.post(
  '/product',
  auth,
  allow('super_admin', 'shop_manager'),
  requireCloudinaryConfig,
  singleImage('image'),
  async (req, res) => {
    try {
      // Determine and verify authorized shop context
      let targetShopId = null;

      if (req.user.role === 'shop_manager') {
        const managerShopId = (req.user.shop?._id || req.user.shop)?.toString();
        const managerTownId = (req.user.town?._id || req.user.town)?.toString();

        if (!managerShopId && !managerTownId) {
          return res.status(403).json({
            message: 'Shop Manager is not assigned to a merchant shop or town location.'
          });
        }

        if (req.body.shopId) {
          const requestedShopId = req.body.shopId.toString();
          const matchesPrimaryShop = Boolean(managerShopId && requestedShopId === managerShopId);
          let shopInTown = null;
          if (!matchesPrimaryShop && managerTownId) {
            shopInTown = await Shop.findOne({ _id: requestedShopId, town: managerTownId }).select('_id');
          }
          if (!matchesPrimaryShop && !shopInTown) {
            // Also allow if this user is explicitly assigned as shop.manager
            const managedShop = await Shop.findOne({ _id: requestedShopId, manager: req.user._id }).select('_id');
            if (!managedShop) {
              return res.status(403).json({
                message: 'Forbidden: Shop Managers can only upload media for shops within their assigned town.'
              });
            }
          }
          targetShopId = requestedShopId;
        } else if (managerShopId) {
          targetShopId = managerShopId;
        } else if (managerTownId) {
          const defaultShop = await Shop.findOne({ town: managerTownId, isActive: true }) ||
                              await Shop.findOne({ town: managerTownId });
          targetShopId = defaultShop ? defaultShop._id.toString() : null;
        }
      } else if (req.user.role === 'super_admin') {
        // Super admin may optionally supply a target shop or leave unassigned
        targetShopId = req.body.shopId || null;
      }

      const result = await uploadImageBuffer(req.file.buffer, {
        folder: 'jesfi/products'
      });

      res.status(201).json({
        message: 'Product image uploaded successfully.',
        secure_url: result.secure_url,
        public_id: result.public_id,
        format: result.format,
        bytes: result.bytes,
        shop: targetShopId
      });
    } catch (err) {
      if (err.code === 'CLOUDINARY_UPLOAD_ERROR') {
        return res.status(502).json({
          message: 'Cloudinary media upload failed. Please try again.'
        });
      }
      res.status(500).json({
        message: 'Internal error during product image upload.',
        error: err.message
      });
    }
  }
);

module.exports = router;

