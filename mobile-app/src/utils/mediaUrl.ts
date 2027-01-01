/**
 * Cloudinary Media URL Optimization Utilities
 *
 * Safely injects lightweight Cloudinary delivery transformations so customer
 * mobile data usage stays low and video playback runs smoothly via hardware H.264.
 * Non-Cloudinary URLs, data URIs, and already-transformed URLs are returned unchanged.
 */

const CLOUDINARY_HOST_RE = /^https?:\/\/res\.cloudinary\.com\//i;
const ALREADY_TRANSFORMED_RE = /\/(?:image|video)\/upload\/(?:[^/]*,)?(?:f_|q_|w_|h_|c_|vc_|so_)/i;

export function optimizeCloudinaryImageUrl(url?: string | null, maxWidth = 600): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || !CLOUDINARY_HOST_RE.test(trimmed)) return trimmed;
  if (!trimmed.includes('/image/upload/') || ALREADY_TRANSFORMED_RE.test(trimmed)) {
    return trimmed;
  }
  const safeWidth = Math.max(100, Math.min(1200, Math.round(maxWidth)));
  return trimmed.replace('/image/upload/', `/image/upload/f_webp,q_auto:good,w_${safeWidth},c_limit/`);
}

export function optimizeCloudinaryVideoUrl(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || !CLOUDINARY_HOST_RE.test(trimmed)) return trimmed;
  if (!trimmed.includes('/video/upload/') || ALREADY_TRANSFORMED_RE.test(trimmed)) {
    return trimmed;
  }
  return trimmed.replace('/video/upload/', '/video/upload/f_mp4,vc_h264,q_auto:eco,w_720,c_limit/');
}

export function getCloudinaryVideoPosterUrl(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || !CLOUDINARY_HOST_RE.test(trimmed) || !trimmed.includes('/video/upload/')) {
    return '';
  }
  const withTransform = ALREADY_TRANSFORMED_RE.test(trimmed)
    ? trimmed
    : trimmed.replace('/video/upload/', '/video/upload/so_0,f_jpg,q_auto:eco,w_720,c_limit/');
  return withTransform.replace(/\.(mp4|mov|webm)(\?.*)?$/i, '.jpg$2');
}
