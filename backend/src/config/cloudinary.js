const cloudinary = require('cloudinary').v2;

/**
 * Validates whether valid Cloudinary credentials are provided in the environment.
 */
function isConfigured() {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  return Boolean(
    CLOUDINARY_CLOUD_NAME &&
    CLOUDINARY_API_KEY &&
    CLOUDINARY_API_SECRET &&
    CLOUDINARY_CLOUD_NAME !== 'your_cloudinary_cloud_name' &&
    CLOUDINARY_API_KEY !== 'your_cloudinary_api_key' &&
    CLOUDINARY_API_SECRET !== 'your_cloudinary_api_secret'
  );
}

// Initialize Cloudinary with environment credentials
if (isConfigured()) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
  });
}

module.exports = {
  cloudinary,
  isConfigured
};

