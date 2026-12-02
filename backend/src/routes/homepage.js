const express = require('express');
const router = express.Router();
const ShowcaseBanner = require('../models/ShowcaseBanner');

/**
 * GET /api/homepage/showcase
 * Public customer-facing endpoint to fetch the currently published showcase banner.
 * Strictly returns only publicly displayable information (no admin IDs or private metadata).
 */
router.get('/showcase', async (_req, res) => {
  try {
    const activeBanner = await ShowcaseBanner.findOne({ isActive: true })
      .select('_id title imageUrl altText aspectRatio targetUrl isActive updatedAt')
      .lean();

    if (!activeBanner) {
      return res.json({
        success: true,
        banner: null
      });
    }

    res.json({
      success: true,
      banner: {
        id: activeBanner._id.toString(),
        title: activeBanner.title,
        imageUrl: activeBanner.imageUrl,
        altText: activeBanner.altText,
        aspectRatio: activeBanner.aspectRatio || 2.5,
        targetUrl: activeBanner.targetUrl || '',
        isActive: true,
        updatedAt: activeBanner.updatedAt
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve active showcase banner.',
      error: err.message
    });
  }
});

module.exports = router;
