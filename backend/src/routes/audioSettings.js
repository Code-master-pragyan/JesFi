const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { auth, allow } = require('../middleware');
const { singleAudio } = require('../middleware/upload');
const AppConfig = require('../models/AppConfig');
const { uploadImageBuffer, isConfigured: isCloudinaryConfigured } = require('../services/cloudinary');

const CONFIG_KEY = 'order_success_sound';
const DEFAULT_AUDIO_FILENAME = 'order-success.mp3';
const DEFAULT_AUDIO_RELATIVE_URL = '/uploads/audio/' + DEFAULT_AUDIO_FILENAME;
const DEFAULT_AUDIO_NAME = 'Celebration Chime (Default)';

/**
 * Helper to construct an absolute URL from a relative path or return external URLs directly.
 */
function resolveFullUrl(req, rawUrl) {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return rawUrl;
  }
  // Construct absolute URL based on incoming request host
  const protocol = req.protocol || 'http';
  const host = req.get('host') || 'localhost:5000';
  const cleanPath = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
  return `${protocol}://${host}${cleanPath}`;
}

/**
 * Helper to retrieve the current active order success sound config.
 */
async function getActiveAudioConfig(req) {
  const setting = await AppConfig.getSetting(CONFIG_KEY, null);

  if (!setting || !setting.url) {
    return {
      enabled: true,
      url: resolveFullUrl(req, DEFAULT_AUDIO_RELATIVE_URL),
      relativeUrl: DEFAULT_AUDIO_RELATIVE_URL,
      name: DEFAULT_AUDIO_NAME,
      isCustom: false,
      sizeBytes: 332369,
      updatedAt: null
    };
  }

  return {
    enabled: setting.enabled !== false,
    url: resolveFullUrl(req, setting.url),
    relativeUrl: setting.url,
    name: setting.name || setting.originalName || 'Custom Order Celebration Sound',
    isCustom: Boolean(setting.isCustom),
    sizeBytes: setting.sizeBytes || null,
    updatedAt: setting.updatedAt || null
  };
}

// Handlers for Audio Settings operations
const handleGetAudioConfig = async (req, res) => {
  try {
    const config = await getActiveAudioConfig(req);
    res.json({
      success: true,
      data: config
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve order success sound configuration.',
      error: err.message
    });
  }
};

const handleUploadAudioMiddleware = (req, res, next) => {
  const contentType = req.headers['content-type'] || '';
  if (contentType.toLowerCase().includes('multipart/form-data')) {
    return singleAudio('audio')(req, res, next);
  }
  next();
};

const handleUpdateAudioConfig = async (req, res) => {
  try {
    let savedUrl = '';
    let originalName = 'Custom Audio';
    let sizeBytes = 0;

    if (req.file) {
      originalName = req.file.originalname;
      sizeBytes = req.file.size;
      let ext = path.extname(originalName).toLowerCase() || '.mp3';
      // Normalize .mpeg to .mp3 so Express automatically serves with audio/mpeg Content-Type
      if (ext === '.mpeg') ext = '.mp3';
      const safeFilename = `order-success-${Date.now()}${ext}`;
      const uploadDir = path.join(__dirname, '../../uploads/audio');

      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }

      const filePath = path.join(uploadDir, safeFilename);
      fs.writeFileSync(filePath, req.file.buffer);
      savedUrl = `/uploads/audio/${safeFilename}`;

      // If Cloudinary is configured, also push to Cloudinary CDN
      if (isCloudinaryConfigured()) {
        try {
          const cloudResult = await uploadImageBuffer(req.file.buffer, {
            folder: 'jesfi/audio',
            cloudinaryOptions: { resource_type: 'video' } // Cloudinary uses resource_type 'video' for audio files
          });
          if (cloudResult && cloudResult.secure_url) {
            savedUrl = cloudResult.secure_url;
          }
        } catch (cloudErr) {
          console.warn('[AudioSettings] Cloudinary audio upload fallback to local static file:', cloudErr.message);
        }
      }
    } else if (req.body && req.body.url) {
      savedUrl = req.body.url.trim();
      originalName = req.body.name || 'Remote Audio Track';
    } else {
      return res.status(400).json({
        success: false,
        message: 'No audio file or URL provided. Please upload an audio file (.mp3, .mpeg, .wav, .m4a).'
      });
    }

    const newSetting = {
      enabled: true,
      url: savedUrl,
      name: originalName,
      isCustom: true,
      sizeBytes,
      updatedAt: new Date()
    };

    await AppConfig.setSetting(CONFIG_KEY, newSetting, req.user._id, 'Order placement celebration music');

    const config = await getActiveAudioConfig(req);
    res.status(200).json({
      success: true,
      message: 'Order celebration sound updated successfully.',
      data: config
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to update order celebration sound.',
      error: err.message
    });
  }
};

const handleToggleAudioConfig = async (req, res) => {
  try {
    const current = await AppConfig.getSetting(CONFIG_KEY, {
      enabled: true,
      url: DEFAULT_AUDIO_RELATIVE_URL,
      name: DEFAULT_AUDIO_NAME,
      isCustom: false
    });

    const updated = {
      ...current,
      enabled: req.body.enabled !== undefined ? Boolean(req.body.enabled) : !current.enabled,
      updatedAt: new Date()
    };

    await AppConfig.setSetting(CONFIG_KEY, updated, req.user._id, 'Toggled celebration music status');

    const config = await getActiveAudioConfig(req);
    res.json({
      success: true,
      message: `Celebration sound ${config.enabled ? 'enabled' : 'disabled'}.`,
      data: config
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to toggle audio status.',
      error: err.message
    });
  }
};

const handleResetAudioConfig = async (req, res) => {
  try {
    await AppConfig.deleteOne({ key: CONFIG_KEY });

    const config = await getActiveAudioConfig(req);
    res.json({
      success: true,
      message: 'Celebration sound reset to default original track.',
      data: config
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to reset audio track.',
      error: err.message
    });
  }
};

// 1. Public route for Customer App
router.get('/order-success-sound', handleGetAudioConfig);

// 2. Admin routes matching /api/admin/settings/order-success-sound
router.post('/order-success-sound', auth, allow('super_admin'), handleUploadAudioMiddleware, handleUpdateAudioConfig);
router.patch('/order-success-sound/toggle', auth, allow('super_admin'), handleToggleAudioConfig);
router.delete('/order-success-sound', auth, allow('super_admin'), handleResetAudioConfig);

// 3. Admin routes matching /api/admin/order-success-sound and backward-compatible paths
router.get('/admin/order-success-sound', auth, allow('super_admin'), handleGetAudioConfig);
router.post('/admin/order-success-sound', auth, allow('super_admin'), handleUploadAudioMiddleware, handleUpdateAudioConfig);
router.patch('/admin/order-success-sound/toggle', auth, allow('super_admin'), handleToggleAudioConfig);
router.delete('/admin/order-success-sound', auth, allow('super_admin'), handleResetAudioConfig);

module.exports = router;
