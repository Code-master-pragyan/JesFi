const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { auth, allow } = require('../middleware');
const { singleAudio } = require('../middleware/upload');
const AppConfig = require('../models/AppConfig');
const { uploadMediaBuffer, deleteImage, isConfigured: isCloudinaryConfigured } = require('../services/cloudinary');

const CONFIG_KEY = 'order_success_sound';
const DEFAULT_AUDIO_FILENAME = 'order-success.mp3';
const DEFAULT_AUDIO_RELATIVE_URL = '/assets/audio/' + DEFAULT_AUDIO_FILENAME;
const DEFAULT_AUDIO_DISK_PATH = path.join(__dirname, '../../assets/audio', DEFAULT_AUDIO_FILENAME);
const LEGACY_DEFAULT_AUDIO_URL = '/uploads/audio/' + DEFAULT_AUDIO_FILENAME;
const DEFAULT_AUDIO_NAME = 'Celebration Chime (Default)';

function getDefaultAudioSize() {
  try {
    if (fs.existsSync(DEFAULT_AUDIO_DISK_PATH)) {
      return fs.statSync(DEFAULT_AUDIO_DISK_PATH).size;
    }
  } catch {}
  return 332369;
}

function localUploadExists(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.startsWith('/uploads/')) return false;
  const uploadsRoot = path.resolve(__dirname, '../../uploads');
  const candidate = path.resolve(uploadsRoot, rawUrl.replace(/^\/uploads\/+/, ''));
  if (!candidate.startsWith(uploadsRoot + path.sep)) return false;
  return fs.existsSync(candidate);
}

/**
 * Helper to construct an absolute URL from a relative path or return external URLs directly.
 */
function resolveFullUrl(req, rawUrl) {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return rawUrl;
  }
  // Respect reverse-proxy headers (Render, Cloudflare, Nginx) so https URLs stay https
  const forwardedProto = req.headers['x-forwarded-proto'];
  const protocol = (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim()) || req.protocol || 'http';
  const host = req.get('host') || 'localhost:5000';
  const cleanPath = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
  return `${protocol}://${host}${cleanPath}`;
}

/**
 * Helper to retrieve the current active order success sound config.
 */
async function getActiveAudioConfig(req) {
  const setting = await AppConfig.getSetting(CONFIG_KEY, null);
  const defaultSize = getDefaultAudioSize();

  if (!setting || !setting.url || setting.url === LEGACY_DEFAULT_AUDIO_URL) {
    return {
      enabled: setting ? setting.enabled !== false : true,
      url: resolveFullUrl(req, DEFAULT_AUDIO_RELATIVE_URL),
      relativeUrl: DEFAULT_AUDIO_RELATIVE_URL,
      name: DEFAULT_AUDIO_NAME,
      isCustom: false,
      previousTrackLost: false,
      sizeBytes: defaultSize,
      updatedAt: setting?.updatedAt || null
    };
  }

  // Detect stale local /uploads/ files wiped by ephemeral container restarts
  if (setting.url.startsWith('/uploads/') && !localUploadExists(setting.url)) {
    return {
      enabled: setting.enabled !== false,
      url: resolveFullUrl(req, DEFAULT_AUDIO_RELATIVE_URL),
      relativeUrl: DEFAULT_AUDIO_RELATIVE_URL,
      name: DEFAULT_AUDIO_NAME,
      isCustom: false,
      previousTrackLost: true,
      sizeBytes: defaultSize,
      updatedAt: setting.updatedAt || null
    };
  }

  return {
    enabled: setting.enabled !== false,
    url: resolveFullUrl(req, setting.url),
    relativeUrl: setting.url,
    name: setting.name || setting.originalName || 'Custom Order Celebration Sound',
    isCustom: Boolean(setting.isCustom),
    previousTrackLost: false,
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
    const previous = await AppConfig.getSetting(CONFIG_KEY, null);
    let savedUrl = '';
    let publicId = null;
    let originalName = 'Custom Audio';
    let sizeBytes = 0;

    if (req.file) {
      originalName = req.file.originalname;
      sizeBytes = req.file.size;
      let ext = path.extname(originalName).toLowerCase() || '.mp3';
      // Normalize .mpeg to .mp3 so browsers & mobile players always recognize audio/mpeg
      if (ext === '.mpeg') ext = '.mp3';

      if (isCloudinaryConfigured()) {
        try {
          const cloudResult = await uploadMediaBuffer(req.file.buffer, {
            folder: 'jesfi/audio',
            resourceType: 'video', // Cloudinary handles audio tracks under resource_type 'video'
            cloudinaryOptions: ext === '.mp3' ? { format: 'mp3' } : {}
          });

          if (!cloudResult || !cloudResult.secure_url) {
            throw new Error('Cloudinary did not return a valid audio URL.');
          }

          savedUrl = cloudResult.secure_url;
          publicId = cloudResult.public_id || null;
        } catch (cloudErr) {
          console.error('[AudioSettings] Cloudinary audio upload failed:', cloudErr.message);
          return res.status(502).json({
            success: false,
            message: `Cloud audio upload failed: ${cloudErr.message || 'Please verify the audio file and try again.'}`
          });
        }
      } else if (process.env.NODE_ENV === 'production') {
        return res.status(503).json({
          success: false,
          message: 'Cloudinary media storage is not configured on this server. Audio uploads require Cloudinary in production.'
        });
      } else {
        const safeFilename = `order-success-${Date.now()}${ext}`;
        const uploadDir = path.join(__dirname, '../../uploads/audio');
        if (!fs.existsSync(uploadDir)) {
          fs.mkdirSync(uploadDir, { recursive: true });
        }
        const filePath = path.join(uploadDir, safeFilename);
        fs.writeFileSync(filePath, req.file.buffer);
        savedUrl = `/uploads/audio/${safeFilename}`;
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
      publicId,
      name: originalName,
      isCustom: true,
      sizeBytes,
      updatedAt: new Date()
    };

    await AppConfig.setSetting(CONFIG_KEY, newSetting, req.user._id, 'Order placement celebration music');

    if (previous?.publicId && previous.publicId !== publicId) {
      await deleteImage(previous.publicId, 'video');
    }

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
    const current = await AppConfig.getSetting(CONFIG_KEY, null);
    if (current?.publicId) {
      await deleteImage(current.publicId, 'video');
    }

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
