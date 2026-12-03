const express = require('express');
const router = express.Router();
const ShowcaseBanner = require('../models/ShowcaseBanner');

function serializeBanner(b) {
  return {
    id: b._id.toString(),
    title: b.title,
    imageUrl: b.imageUrl,
    mediaType: b.mediaType || 'image',
    altText: b.altText,
    aspectRatio: b.aspectRatio && b.aspectRatio <= 1.75 ? b.aspectRatio : 1.65,
    mediaFraming: {
      focusX: b.mediaFraming?.focusX ?? 50,
      focusY: b.mediaFraming?.focusY ?? 50,
      zoom: b.mediaFraming?.zoom ?? 1
    },
    displayOrder: b.displayOrder ?? 0,
    targetUrl: b.targetUrl || '',
    isActive: true,
    updatedAt: b.updatedAt
  };
}

/**
 * GET /api/homepage/showcase
 * Public customer-facing endpoint to fetch all active showcase carousel slides.
 */
router.get('/showcase', async (_req, res) => {
  try {
    const activeBanners = await ShowcaseBanner.find({ isActive: true })
      .select('_id title imageUrl mediaType altText aspectRatio mediaFraming displayOrder targetUrl isActive updatedAt')
      .sort({ displayOrder: 1, createdAt: -1 })
      .lean();

    const serialized = activeBanners.map(serializeBanner);

    res.json({
      success: true,
      banners: serialized,
      banner: serialized[0] || null
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve active showcase banners.',
      error: err.message
    });
  }
});

module.exports = router;
