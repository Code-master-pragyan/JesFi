const multer = require('multer');
const path = require('path');

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

/**
 * Validates the binary magic numbers of an image buffer to prevent
 * MIME spoofing (e.g. executable renamed as .png).
 */
function validateImageBuffer(buffer) {
  if (!buffer || buffer.length < 12) {
    return false;
  }
  // JPEG: starts with FF D8 FF
  if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
    return 'image/jpeg';
  }
  // PNG: starts with 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) {
    return 'image/png';
  }
  // WebP: starts with RIFF (52 49 46 46) and bytes 8-11 are WEBP (57 45 42 50)
  if (
    buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
  ) {
    return 'image/webp';
  }

  return false;
}

// Multer memory storage (never write to ephemeral local filesystem)
const storage = multer.memoryStorage();

const multerInstance = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext) || !ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      const err = new Error('Unsupported image format. Allowed formats: JPEG, PNG, WebP.');
      err.code = 'INVALID_IMAGE_FORMAT';
      return cb(err, false);
    }
    cb(null, true);
  }
});

/**
 * Middleware factory for single image upload with full validation
 * @param {string} fieldName - Name of multipart form-data field (default: 'image')
 */
function singleImage(fieldName = 'image') {
  const uploadHandler = multerInstance.single(fieldName);

  return (req, res, next) => {
    uploadHandler(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ 
              message: 'File too large. Maximum permitted image size is 5 MB.' 
            });
          }
          return res.status(400).json({ message: err.message });
        }
        if (err.code === 'INVALID_IMAGE_FORMAT') {
          return res.status(400).json({ message: err.message });
        }
        return res.status(400).json({ message: err.message || 'Image upload error' });
      }

      // Check if file was provided
      if (!req.file) {
        return res.status(400).json({ 
          message: `No image file provided. Please attach a file under field '${fieldName}'.` 
        });
      }

      // Deep binary validation (magic byte check)
      const detectedMime = validateImageBuffer(req.file.buffer);
      if (!detectedMime) {
        return res.status(400).json({ 
          message: 'Invalid file content. The file is corrupted or not a genuine JPEG, PNG, or WebP image.' 
        });
      }

      req.file.verifiedMimeType = detectedMime;
      next();
    });
  };
}

const MAX_AUDIO_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_AUDIO_EXTENSIONS = ['.mp3', '.mpeg', '.wav', '.m4a', '.aac', '.ogg', '.webm', '.flac', '.mp4'];
const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/x-mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/m4a',
  'audio/x-m4a',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'application/ogg',
  'audio/webm',
  'audio/flac',
  'audio/x-mpeg',
  'audio/mp4a-latm',
  'video/mp4',
  'video/mpeg',
  'video/webm',
  'application/octet-stream' // Browsers sometimes classify MPEG audio as octet-stream
];

const audioMulterInstance = multer({
  storage,
  limits: {
    fileSize: MAX_AUDIO_FILE_SIZE_BYTES,
    files: 1
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const isAllowedExt = ALLOWED_AUDIO_EXTENSIONS.includes(ext);
    const isAllowedMime = ALLOWED_AUDIO_MIME_TYPES.includes(file.mimetype) || (file.mimetype && file.mimetype.startsWith('audio/'));
    if (!isAllowedExt && !isAllowedMime) {
      const err = new Error('Unsupported audio format. Allowed formats: MP3, MPEG, WAV, M4A, AAC, OGG, WEBM.');
      err.code = 'INVALID_AUDIO_FORMAT';
      return cb(err, false);
    }
    cb(null, true);
  }
});

function singleAudio(fieldName = 'audio') {
  const uploadHandler = audioMulterInstance.single(fieldName);

  return (req, res, next) => {
    uploadHandler(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            message: `Audio file exceeds maximum allowed size of ${MAX_AUDIO_FILE_SIZE_BYTES / (1024 * 1024)}MB.`
          });
        }
        if (err.code === 'INVALID_AUDIO_FORMAT') {
          return res.status(400).json({ message: err.message });
        }
        return res.status(400).json({ message: 'Error processing audio upload: ' + err.message });
      }

      if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
        return res.status(400).json({
          success: false,
          message: `No valid audio file provided. Please attach a non-empty file under field '${fieldName}'.`
        });
      }

      next();
    });
  };
}

module.exports = {
  singleImage,
  singleAudio,
  validateImageBuffer,
  MAX_FILE_SIZE_BYTES,
  MAX_AUDIO_FILE_SIZE_BYTES,
  ALLOWED_MIME_TYPES,
  ALLOWED_AUDIO_EXTENSIONS
};
