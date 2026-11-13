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

module.exports = {
  singleImage,
  validateImageBuffer,
  MAX_FILE_SIZE_BYTES,
  ALLOWED_MIME_TYPES
};
