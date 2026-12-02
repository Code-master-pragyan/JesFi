const express = require('express');
const router = express.Router();
const multer = require('multer');
const ShowcaseBanner = require('../models/ShowcaseBanner');
const { uploadImageBuffer, deleteImage, isConfigured } = require('../services/cloudinary');

// Multer memory storage (5MB max)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      const err = new Error('Unsupported image format. Allowed: JPEG, PNG, WebP.');
      err.code = 'INVALID_IMAGE_FORMAT';
      return cb(err, false);
    }
    cb(null, true);
  }
});

/**
 * Optional upload middleware: parses multipart if present, passes through if JSON
 */
function optionalUpload(req, res, next) {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('multipart/form-data')) {
    upload.single('image')(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ message: 'File too large. Maximum permitted image size is 5 MB.' });
        }
        return res.status(400).json({ message: err.message || 'Image upload error' });
      }
      next();
    });
  } else {
    next();
  }
}

/**
 * Helper to process media upload
 */
async function processMedia(file, fallbackUrl) {
  if (file && file.buffer) {
    if (isConfigured()) {
      const result = await uploadImageBuffer(file.buffer, {
        folder: 'jesfi/homepage-showcase'
      });
      return {
        imageUrl: result.secure_url,
        publicId: result.public_id
      };
    } else {
      // Local/Test fallback: Base64 data URI
      return {
        imageUrl: `data:${file.mimetype};base64,${file.buffer.toString('base64')}`,
        publicId: null
      };
    }
  }

  if (fallbackUrl && typeof fallbackUrl === 'string' && fallbackUrl.trim().length > 0) {
    return {
      imageUrl: fallbackUrl.trim(),
      publicId: null
    };
  }

  return null;
}

// ============================================================================
// SUPER ADMIN HOMEPAGE SHOWCASE BANNER MANAGEMENT APIS
// ============================================================================

/**
 * GET /api/admin/homepage-showcase
 * Retrieves all showcase banners with the currently active banner.
 */
router.get('/', async (_req, res) => {
  try {
    const banners = await ShowcaseBanner.find()
      .populate('createdBy', 'name email role')
      .populate('updatedBy', 'name email role')
      .sort({ isActive: -1, createdAt: -1 });

    const activeBanner = banners.find((b) => b.isActive) || null;

    res.json({
      success: true,
      count: banners.length,
      activeBanner,
      banners
    });
  } catch (err) {
    res.status(500).json({
      message: 'Failed to retrieve showcase banners.',
      error: err.message
    });
  }
});

/**
 * POST /api/admin/homepage-showcase
 * Creates or publishes a new showcase banner.
 * Supports multipart form-data (field 'image') or JSON (field 'imageUrl').
 * Enforces business rule: if isActive is true, all other banners are deactivated.
 */
router.post('/', optionalUpload, async (req, res) => {
  try {
    const { title, altText, aspectRatio, targetUrl, isActive } = req.body;
    const media = await processMedia(req.file, req.body.imageUrl);

    if (!media || !media.imageUrl) {
      return res.status(400).json({
        message: 'Banner image is required. Provide an image file under field "image" or an "imageUrl".'
      });
    }

    const shouldBeActive = isActive === true || isActive === 'true';

    // Enforce business rule: At most one banner can be active
    if (shouldBeActive) {
      await ShowcaseBanner.updateMany({}, { $set: { isActive: false } });
    }

    const newBanner = new ShowcaseBanner({
      title: (title || '').trim() || 'Promotional Banner',
      imageUrl: media.imageUrl,
      publicId: media.publicId,
      altText: (altText || '').trim() || 'JesFi Promotional Showcase Banner',
      aspectRatio: Number(aspectRatio) > 0 ? Number(aspectRatio) : 2.5,
      targetUrl: (targetUrl || '').trim(),
      isActive: shouldBeActive,
      createdBy: req.user?._id || null,
      updatedBy: req.user?._id || null
    });

    await newBanner.save();

    res.status(201).json({
      success: true,
      message: shouldBeActive ? 'Showcase banner published and set live successfully.' : 'Showcase banner saved as inactive.',
      banner: newBanner
    });
  } catch (err) {
    res.status(500).json({
      message: 'Failed to create showcase banner.',
      error: err.message
    });
  }
});

/**
 * PUT /api/admin/homepage-showcase/:id
 * Updates banner information or replaces uploaded media.
 */
router.put('/:id', optionalUpload, async (req, res) => {
  try {
    const banner = await ShowcaseBanner.findById(req.params.id);
    if (!banner) {
      return res.status(404).json({ message: 'Showcase banner not found.' });
    }

    const { title, altText, aspectRatio, targetUrl, isActive } = req.body;
    const newMedia = await processMedia(req.file, req.body.imageUrl);

    // If new image provided, update and clean up previous Cloudinary asset
    if (newMedia && newMedia.imageUrl) {
      if (banner.publicId && banner.publicId !== newMedia.publicId) {
        deleteImage(banner.publicId).catch(() => {});
      }
      banner.imageUrl = newMedia.imageUrl;
      banner.publicId = newMedia.publicId;
    }

    if (title !== undefined) banner.title = title.trim();
    if (altText !== undefined) banner.altText = altText.trim();
    if (aspectRatio !== undefined && Number(aspectRatio) > 0) banner.aspectRatio = Number(aspectRatio);
    if (targetUrl !== undefined) banner.targetUrl = targetUrl.trim();

    if (isActive !== undefined) {
      const willBeActive = isActive === true || isActive === 'true';
      if (willBeActive && !banner.isActive) {
        // Deactivate all others
        await ShowcaseBanner.updateMany({ _id: { $ne: banner._id } }, { $set: { isActive: false } });
      }
      banner.isActive = willBeActive;
    }

    banner.updatedBy = req.user?._id || null;
    await banner.save();

    res.json({
      success: true,
      message: 'Showcase banner updated successfully.',
      banner
    });
  } catch (err) {
    res.status(500).json({
      message: 'Failed to update showcase banner.',
      error: err.message
    });
  }
});

/**
 * PATCH /api/admin/homepage-showcase/:id/status
 * Toggles or sets the active/inactive status of a showcase banner.
 */
router.patch('/:id/status', async (req, res) => {
  try {
    const banner = await ShowcaseBanner.findById(req.params.id);
    if (!banner) {
      return res.status(404).json({ message: 'Showcase banner not found.' });
    }

    const newStatus = req.body.isActive === true || req.body.isActive === 'true';

    if (newStatus) {
      // Deactivate all other banners
      await ShowcaseBanner.updateMany({ _id: { $ne: banner._id } }, { $set: { isActive: false } });
      banner.isActive = true;
    } else {
      banner.isActive = false;
    }

    banner.updatedBy = req.user?._id || null;
    await banner.save();

    res.json({
      success: true,
      message: banner.isActive ? 'Banner activated and published live.' : 'Banner deactivated.',
      banner
    });
  } catch (err) {
    res.status(500).json({
      message: 'Failed to update showcase banner status.',
      error: err.message
    });
  }
});

/**
 * DELETE /api/admin/homepage-showcase/:id
 * Permanently deletes a showcase banner and cleans up its media asset.
 */
router.delete('/:id', async (req, res) => {
  try {
    const banner = await ShowcaseBanner.findById(req.params.id);
    if (!banner) {
      return res.status(404).json({ message: 'Showcase banner not found.' });
    }

    // Clean up Cloudinary asset if safe to do so
    if (banner.publicId) {
      deleteImage(banner.publicId).catch(() => {});
    }

    await ShowcaseBanner.findByIdAndDelete(banner._id);

    res.json({
      success: true,
      message: 'Showcase banner deleted successfully.',
      id: banner._id
    });
  } catch (err) {
    res.status(500).json({
      message: 'Failed to delete showcase banner.',
      error: err.message
    });
  }
});

module.exports = router;
