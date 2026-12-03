const { cloudinary, isConfigured } = require('../config/cloudinary');
const { Readable } = require('stream');

/**
 * Uploads an in-memory media buffer (image, video, or audio) to Cloudinary.
 *
 * @param {Buffer} buffer - File buffer from Multer memoryStorage
 * @param {Object} options - Upload options
 * @param {string} options.folder - Destination Cloudinary folder
 * @param {string} [options.resourceType='image'] - 'image' | 'video' | 'raw' | 'auto'
 * @param {Object} [options.cloudinaryOptions] - Additional Cloudinary parameters
 * @returns {Promise<{ secure_url: string, public_id: string, format: string, bytes: number }>}
 */
async function uploadMediaBuffer(buffer, options = {}) {
  if (!isConfigured()) {
    const err = new Error('Cloudinary media storage is not configured on this server.');
    err.code = 'CLOUDINARY_NOT_CONFIGURED';
    throw err;
  }

  if (!buffer || !Buffer.isBuffer(buffer)) {
    throw new Error('Valid media buffer is required for upload.');
  }

  const folder = options.folder || 'jesfi/general';
  const requestedType = options.cloudinaryOptions?.resource_type || options.resourceType;
  const resourceType = ['image', 'video', 'raw', 'auto'].includes(requestedType) ? requestedType : 'image';

  return new Promise((resolve, reject) => {
    const uploadParams = {
      folder,
      resource_type: resourceType,
      ...(resourceType === 'image' && !options.cloudinaryOptions?.format ? { format: 'webp' } : {}),
      ...(options.cloudinaryOptions || {})
    };

    const uploadStream = cloudinary.uploader.upload_stream(
      uploadParams,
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
          height: result.height,
          resource_type: result.resource_type || resourceType
        });
      }
    );

    Readable.from(buffer).pipe(uploadStream);
  });
}

async function uploadImageBuffer(buffer, options = {}) {
  return uploadMediaBuffer(buffer, { ...options, resourceType: 'image' });
}

/**
 * Deletes a previously uploaded asset from Cloudinary by its public_id.
 */
async function deleteImage(publicId, resourceType = 'image') {
  if (!isConfigured() || !publicId) {
    return false;
  }

  try {
    const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
    return result.result === 'ok';
  } catch (err) {
    console.error(`Failed to delete Cloudinary asset [${publicId}]:`, err.message);
    return false;
  }
}

module.exports = {
  uploadMediaBuffer,
  uploadImageBuffer,
  deleteImage,
  isConfigured
};

