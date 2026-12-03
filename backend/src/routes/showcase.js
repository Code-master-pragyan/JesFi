const express = require('express');
const router = express.Router();
const multer = require('multer');
const ShowcaseBanner = require('../models/ShowcaseBanner');
const { uploadMediaBuffer, deleteImage, isConfigured } = require('../services/cloudinary');

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const ALLOWED_TYPES = [...IMAGE_TYPES, ...VIDEO_TYPES];

// Multer memory storage (25MB max for posters & short promo videos)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_TYPES.includes(file.mimetype)) {
      const err = new Error('Unsupported format. Allowed images: JPEG, PNG, WebP. Allowed videos: MP4, WebM, MOV.');
      err.code = 'INVALID_MEDIA_FORMAT';
      return cb(err, false);
    }
    cb(null, true);
  }
});

function optionalUpload(req, res, next) {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('multipart/form-data')) {
    upload.fields([
      { name: 'media', maxCount: 1 },
      { name: 'image', maxCount: 1 }
    ])(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ message: 'File too large. Maximum permitted size is 25 MB.' });
        }
        return res.status(400).json({ message: err.message || 'Media upload error' });
      }
      req.file = req.files?.media?.[0] || req.files?.image?.[0] || null;
      next();
    });
  } else {
    next();
  }
}

function parseMediaFraming(rawFraming, body) {
  let parsed = rawFraming;
  if (typeof rawFraming === 'string') {
    try {
      parsed = JSON.parse(rawFraming);
    } catch {
      parsed = null;
    }
  }
  const focusX = Number(parsed?.focusX ?? body?.focusX ?? 50);
  const focusY = Number(parsed?.focusY ?? body?.focusY ?? 50);
  const zoom = Number(parsed?.zoom ?? body?.zoom ?? 1);
  return {
    focusX: Number.isFinite(focusX) ? Math.min(100, Math.max(0, focusX)) : 50,
    focusY: Number.isFinite(focusY) ? Math.min(100, Math.max(0, focusY)) : 50,
    zoom: Number.isFinite(zoom) ? Math.min(3, Math.max(1, zoom)) : 1
  };
}

function inferMediaType(url, explicitType) {
  if (explicitType === 'video' || explicitType === 'image') return explicitType;
  if (typeof url === 'string' && /\.(mp4|webm|mov)(\?|$)/i.test(url)) return 'video';
  if (typeof url === 'string' && url.startsWith('data:video/')) return 'video';
  return 'image';
}

async function processMedia(file, fallbackUrl, explicitType) {
  if (file && file.buffer) {
    const resourceType = VIDEO_TYPES.includes(file.mimetype) ? 'video' : 'image';
    if (isConfigured()) {
      const result = await uploadMediaBuffer(file.buffer, {
        folder: 'jesfi/homepage-showcase',
        resourceType
      });
      return {
        imageUrl: result.secure_url,
        publicId: result.public_id,
        mediaType: resourceType
      };
    }
    return {
      imageUrl: `data:${file.mimetype};base64,${file.buffer.toString('base64')}`,
      publicId: null,
      mediaType: resourceType
    };
  }

  if (fallbackUrl && typeof fallbackUrl === 'string' && fallbackUrl.trim().length > 0) {
    const trimmed = fallbackUrl.trim();
    return {
      imageUrl: trimmed,
      publicId: null,
      mediaType: inferMediaType(trimmed, explicitType)
    };
  }

  return null;
}

// GET /api/admin/homepage-showcase
router.get('/', async (_req, res) => {
  try {
    const banners = await ShowcaseBanner.find()
      .populate('createdBy', 'name email role')
      .populate('updatedBy', 'name email role')
      .sort({ isActive: -1, displayOrder: 1, createdAt: -1 });

    const activeBanners = banners.filter((b) => b.isActive);

    res.json({
      success: true,
      count: banners.length,
      activeBanner: activeBanners[0] || null,
      activeBanners,
      banners
    });
  } catch (err) {
    res.status(500).json({
      message: 'Failed to retrieve showcase banners.',
      error: err.message
    });
  }
});

// POST /api/admin/homepage-showcase (supports multiple active carousel slides)
router.post('/', optionalUpload, async (req, res) => {
  try {
    const { title, altText, aspectRatio, targetUrl, isActive, displayOrder, mediaType } = req.body;
    const media = await processMedia(req.file, req.body.imageUrl, mediaType);

    if (!media || !media.imageUrl) {
      return res.status(400).json({
        message: 'Banner media is required. Provide an image/video file or media URL.'
      });
    }

    const shouldBeActive = isActive === undefined ? true : (isActive === true || isActive === 'true');
    const framing = parseMediaFraming(req.body.mediaFraming, req.body);

    let resolvedOrder = Number(displayOrder);
    if (!Number.isFinite(resolvedOrder)) {
      resolvedOrder = await ShowcaseBanner.countDocuments();
    }

    const newBanner = new ShowcaseBanner({
      title: (title || '').trim() || 'Promotional Slide',
      imageUrl: media.imageUrl,
      mediaType: media.mediaType,
      publicId: media.publicId,
      altText: (altText || '').trim() || 'JesFi Promotional Showcase Slide',
      aspectRatio: Number(aspectRatio) > 0 ? Number(aspectRatio) : 1.65,
      mediaFraming: framing,
      displayOrder: resolvedOrder,
      targetUrl: (targetUrl || '').trim(),
      isActive: shouldBeActive,
      createdBy: req.user?._id || null,
      updatedBy: req.user?._id || null
    });

    await newBanner.save();

    res.status(201).json({
      success: true,
      message: shouldBeActive ? 'Slide added to live carousel.' : 'Slide saved as draft.',
      banner: newBanner
    });
  } catch (err) {
    res.status(500).json({
      message: 'Failed to create showcase slide.',
      error: err.message
    });
  }
});

// PUT /api/admin/homepage-showcase/:id
router.put('/:id', optionalUpload, async (req, res) => {
  try {
    const banner = await ShowcaseBanner.findById(req.params.id);
    if (!banner) {
      return res.status(404).json({ message: 'Showcase slide not found.' });
    }

    const { title, altText, aspectRatio, targetUrl, isActive, displayOrder, mediaType } = req.body;
    const newMedia = await processMedia(req.file, req.body.imageUrl, mediaType || banner.mediaType);

    if (newMedia && newMedia.imageUrl && newMedia.imageUrl !== banner.imageUrl) {
      if (banner.publicId && banner.publicId !== newMedia.publicId) {
        deleteImage(banner.publicId, banner.mediaType || 'image').catch(() => {});
      }
      banner.imageUrl = newMedia.imageUrl;
      banner.publicId = newMedia.publicId;
      banner.mediaType = newMedia.mediaType;
    } else if (mediaType === 'image' || mediaType === 'video') {
      banner.mediaType = mediaType;
    }

    if (title !== undefined) banner.title = title.trim();
    if (altText !== undefined) banner.altText = altText.trim();
    if (aspectRatio !== undefined && Number(aspectRatio) > 0) banner.aspectRatio = Number(aspectRatio);
    if (displayOrder !== undefined && Number.isFinite(Number(displayOrder))) {
      banner.displayOrder = Number(displayOrder);
    }
    if (req.body.mediaFraming !== undefined || req.body.focusX !== undefined || req.body.zoom !== undefined) {
      banner.mediaFraming = parseMediaFraming(req.body.mediaFraming, req.body);
    }
    if (targetUrl !== undefined) banner.targetUrl = targetUrl.trim();
    if (isActive !== undefined) {
      banner.isActive = isActive === true || isActive === 'true';
    }

    banner.updatedBy = req.user?._id || null;
    await banner.save();

    res.json({
      success: true,
      message: 'Showcase slide updated successfully.',
      banner
    });
  } catch (err) {
    res.status(500).json({
      message: 'Failed to update showcase slide.',
      error: err.message
    });
  }
});

// PATCH /api/admin/homepage-showcase/:id/status
router.patch('/:id/status', async (req, res) => {
  try {
    const banner = await ShowcaseBanner.findById(req.params.id);
    if (!banner) {
      return res.status(404).json({ message: 'Showcase slide not found.' });
    }

    banner.isActive = req.body.isActive === true || req.body.isActive === 'true';
    banner.updatedBy = req.user?._id || null;
    await banner.save();

    res.json({
      success: true,
      message: banner.isActive ? 'Slide activated in carousel.' : 'Slide deactivated.',
      banner
    });
  } catch (err) {
    res.status(500).json({
      message: 'Failed to update showcase slide status.',
      error: err.message
    });
  }
});

// DELETE /api/admin/homepage-showcase/:id
router.delete('/:id', async (req, res) => {
  try {
    const banner = await ShowcaseBanner.findById(req.params.id);
    if (!banner) {
      return res.status(404).json({ message: 'Showcase slide not found.' });
    }

    if (banner.publicId) {
      deleteImage(banner.publicId, banner.mediaType || 'image').catch(() => {});
    }

    await ShowcaseBanner.findByIdAndDelete(banner._id);

    res.json({
      success: true,
      message: 'Showcase slide deleted successfully.',
      id: banner._id
    });
  } catch (err) {
    res.status(500).json({
      message: 'Failed to delete showcase slide.',
      error: err.message
    });
  }
});

module.exports = router;
