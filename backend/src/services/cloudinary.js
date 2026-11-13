const { cloudinary, isConfigured } = require('../config/cloudinary');
const { Readable } = require('stream');

/**
 * Uploads an in-memory image buffer to Cloudinary.
 *
 * @param {Buffer} buffer - Image file buffer from Multer memoryStorage
 * @param {Object} options - Upload options
 * @param {string} options.folder - Destination Cloudinary folder ('jesfi/shopping-slips' | 'jesfi/products')
 * @param {Object} [options.cloudinaryOptions] - Additional Cloudinary parameters
 * @returns {Promise<{ secure_url: string, public_id: string, format: string, bytes: number }>}
 */
async function uploadImageBuffer(buffer, options = {}) {
  if (!isConfigured()) {
    const err = new Error('Cloudinary media storage is not configured on this server.');
    err.code = 'CLOUDINARY_NOT_CONFIGURED';
    throw err;
  }

  if (!buffer || !Buffer.isBuffer(buffer)) {
    throw new Error('Valid image buffer is required for upload.');
  }

  const folder = options.folder || 'jesfi/general';

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
        format: 'webp', // Deliver standardized WebP
        ...(options.cloudinaryOptions || {})
      },
      (error, result) => {
        if (error) {
          const uploadErr = new Error(error.message || 'Media upload failed.');
          uploadErr.code = 'CLOUDINARY_UPLOAD_ERROR';
          return reject(uploadErr);
        }

        resolve({
          secure_url: result.secure_url,
          public_id: result.public_id,
          format: result.format,
          bytes: result.bytes,
          width: result.width,
          height: result.height
        });
      }
    );

    Readable.from(buffer).pipe(uploadStream);
  });
}

/**
 * Deletes a previously uploaded image from Cloudinary by its public_id.
 * Used for rollback / cleanup if subsequent operations fail.
 *
 * @param {string} publicId - The Cloudinary public_id
 */
async function deleteImage(publicId) {
  if (!isConfigured() || !publicId) {
    return false;
  }

  try {
    const result = await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
    return result.result === 'ok';
  } catch (err) {
    // Non-blocking log for cleanup
    console.error(`Failed to delete Cloudinary asset [${publicId}]:`, err.message);
    return false;
  }
}

module.exports = {
  uploadImageBuffer,
  deleteImage,
  isConfigured
};

