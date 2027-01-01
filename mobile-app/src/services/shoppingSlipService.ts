import { API_URL, request } from './api';

export type ShoppingSlipStatus =
  | 'submitted'
  | 'reviewing'
  | 'quoted'
  | 'accepted'
  | 'rejected'
  | 'converted'
  | string;

export interface QuotationItem {
  product?: string | null;
  name: string;
  price: number;
  quantity: number;
  unit?: string;
}

export interface ShoppingSlipData {
  _id: string;
  id?: string;
  customer: string;
  customerName: string;
  phone: string;
  shop?: {
    _id?: string;
    id?: string;
    name: string;
    category?: string;
    address?: string;
    phone?: string;
    location?: any;
  } | null;
  town?: {
    _id?: string;
    id?: string;
    name: string;
    district?: string;
  } | null;
  imageUrl: string;
  notes?: string;
  deliveryAddress: {
    label?: string;
    address: string;
    lat: number;
    lng: number;
  };
  status: ShoppingSlipStatus;
  quotedItems?: QuotationItem[];
  subtotal?: number;
  deliveryFee?: number;
  totalQuotedAmount?: number;
  operatorNotes?: string;
  orderId?: any;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSlipPayload {
  imageUrl: string;
  notes?: string;
  deliveryAddress: {
    label?: string;
    address: string;
    lat: number;
    lng: number;
  };
  shop?: string | null;
  town?: string | null;
}

export interface SlipStatusMeta {
  label: string;
  textColor: string;
  bgColor: string;
  borderColor: string;
  icon: string;
  description: string;
}

export const MAX_SLIP_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_SLIP_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ALLOWED_SLIP_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

/**
 * Validates an image file against size and format requirements.
 */
export function validateSlipImage(file: {
  uri: string;
  fileSize?: number;
  mimeType?: string;
  fileName?: string;
}): { valid: boolean; error?: string } {
  if (!file || !file.uri) {
    return { valid: false, error: 'No image file selected.' };
  }

  // File size check (if available from picker)
  if (file.fileSize && file.fileSize > MAX_SLIP_FILE_SIZE) {
    const sizeMb = (file.fileSize / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `File is too large (${sizeMb} MB). Maximum allowed size is 5 MB.`,
    };
  }

  // MIME type check
  if (file.mimeType && !ALLOWED_SLIP_MIME_TYPES.includes(file.mimeType.toLowerCase())) {
    return {
      valid: false,
      error: 'Unsupported image format. Allowed formats: JPEG, PNG, WebP.',
    };
  }

  // File extension fallback check
  const pathToCheck = file.fileName || file.uri || '';
  const lowerPath = pathToCheck.toLowerCase();
  const hasValidExt = ALLOWED_SLIP_EXTENSIONS.some((ext) => lowerPath.endsWith(ext));

  // If MIME is missing and extension is not standard image
  if (!file.mimeType && !hasValidExt && !lowerPath.includes('image')) {
    return {
      valid: false,
      error: 'Please select a valid image file (JPEG, PNG, or WebP).',
    };
  }

  return { valid: true };
}

/**
 * Returns customer-facing styling and descriptive copy for slip statuses.
 */
export function getSlipStatusMeta(status: ShoppingSlipStatus): SlipStatusMeta {
  const norm = String(status || '').toLowerCase().trim();

  switch (norm) {
    case 'submitted':
      return {
        label: 'Slip Submitted',
        textColor: '#B45309',
        bgColor: '#FEF3C7',
        borderColor: '#FDE68A',
        icon: 'document-text-outline',
        description: 'Store has received your handwritten list and will inspect items soon.',
      };
    case 'reviewing':
      return {
        label: 'Under Review',
        textColor: '#6D28D9',
        bgColor: '#EDE9FE',
        borderColor: '#DDD6FE',
        icon: 'search-outline',
        description: 'Store manager is currently itemizing products and pricing.',
      };
    case 'quoted':
      return {
        label: 'Quotation Ready',
        textColor: '#1D4ED8',
        bgColor: '#DBEAFE',
        borderColor: '#BFDBFE',
        icon: 'receipt-outline',
        description: 'Quotation received! Please review the itemized list and prices.',
      };
    case 'accepted':
      return {
        label: 'Quotation Accepted',
        textColor: '#15803D',
        bgColor: '#DCFCE7',
        borderColor: '#BBF7D0',
        icon: 'checkmark-circle-outline',
        description: 'You accepted the quotation. Order is being processed.',
      };
    case 'rejected':
      return {
        label: 'Quotation Declined',
        textColor: '#B91C1C',
        bgColor: '#FEE2E2',
        borderColor: '#FECACA',
        icon: 'close-circle-outline',
        description: 'You declined this quotation.',
      };
    case 'converted':
      return {
        label: 'Converted to Order',
        textColor: '#15803D',
        bgColor: '#DCFCE7',
        borderColor: '#BBF7D0',
        icon: 'bag-check-outline',
        description: 'This slip was converted into an active delivery order.',
      };
    default:
      return {
        label: norm.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase()) || 'Submitted',
        textColor: '#374151',
        bgColor: '#F3F4F6',
        borderColor: '#E5E7EB',
        icon: 'information-circle-outline',
        description: 'Status updated by store.',
      };
  }
}

export const shoppingSlipService = {
  /**
   * Uploads physical grocery list photo to Cloudinary via backend (/api/uploads/slip).
   */
  async uploadSlipImage(
    imageUri: string,
    token: string
  ): Promise<{ secure_url: string; public_id: string; format?: string; bytes?: number }> {
    if (!token) {
      throw new Error('Authentication required to upload shopping slips.');
    }
    if (!imageUri) {
      throw new Error('Image URI is required for upload.');
    }

    const rawSegment = imageUri.split('?')[0].split('/').pop() || '';
    let ext = rawSegment.includes('.') ? (rawSegment.split('.').pop()?.toLowerCase() || 'jpg') : 'jpg';
    if (!['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
      ext = 'jpg';
    }
    const baseName = rawSegment.replace(/\.[^.]+$/, '') || `slip_${Date.now()}`;
    const filename = `${baseName}.${ext}`;
    const mimeType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

    const formData = new FormData();
    formData.append('image', {
      uri: imageUri,
      name: filename,
      type: mimeType,
    } as any);

    const baseRoot = String(API_URL || '').replace(/\/+$/, '').replace(/\/api$/i, '');
    const uploadUrl = `${baseRoot}/api/uploads/slip`;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timedOut = false;
    const timeoutId = controller
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, 45000)
      : null;

    let response: Response;
    try {
      response = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (err: any) {
      if (timedOut || err?.name === 'AbortError') {
        throw new Error('Slip upload timed out on slow network. Please try again.');
      }
      throw err;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    const raw = await response.json().catch(() => ({}));
    const data = raw && typeof raw === 'object' ? raw : {};

    if (!response.ok) {
      throw new Error(data.message || 'Failed to upload shopping slip image to cloud storage.');
    }

    if (!data.secure_url) {
      throw new Error('Upload succeeded but no image URL was returned.');
    }

    return {
      secure_url: data.secure_url,
      public_id: data.public_id || '',
      format: data.format,
      bytes: data.bytes,
    };
  },

  /**
   * Submits a newly created shopping slip (/api/slips).
   */
  async submitShoppingSlip(payload: CreateSlipPayload, token: string): Promise<ShoppingSlipData> {
    if (!token) {
      throw new Error('Authentication required to submit shopping slips.');
    }
    if (!payload.imageUrl) {
      throw new Error('Shopping slip image is required.');
    }
    if (
      !payload.deliveryAddress ||
      !payload.deliveryAddress.address ||
      !Number.isFinite(payload.deliveryAddress.lat) ||
      !Number.isFinite(payload.deliveryAddress.lng)
    ) {
      throw new Error('Valid delivery address and GPS coordinates are required.');
    }

    const res = await request(
      '/slips',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    );

    return res;
  },

  /**
   * Fetches the customer's submitted shopping slips (/api/slips/mine).
   */
  async fetchMySlips(token: string): Promise<ShoppingSlipData[]> {
    if (!token) {
      throw new Error('Authentication required to view your shopping slips.');
    }

    const res = await request('/slips/mine', { method: 'GET' }, token);
    return Array.isArray(res) ? res : res?.data || [];
  },

  /**
   * Fetches single slip details by ID (/api/slips/:id).
   */
  async fetchSlipDetails(slipId: string, token: string): Promise<ShoppingSlipData> {
    if (!token) {
      throw new Error('Authentication required to view shopping slip details.');
    }
    if (!slipId) {
      throw new Error('Shopping slip ID is required.');
    }

    const res = await request(`/slips/${slipId}`, { method: 'GET' }, token);
    return res && res.data ? res.data : res;
  },

  /**
   * Customer accepts quotation (/api/slips/:id/accept) -> Converts to live Order.
   */
  async acceptQuotation(
    slipId: string,
    token: string,
    paymentMethod: string = 'Cash on Delivery'
  ): Promise<{ message: string; order: any }> {
    if (!token) {
      throw new Error('Authentication required to accept quotation.');
    }
    if (!slipId) {
      throw new Error('Shopping slip ID is required.');
    }

    const idempotencyKey = `slip_accept_${slipId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const res = await request(
      `/slips/${slipId}/accept`,
      {
        method: 'POST',
        timeoutMs: 30000,
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ paymentMethod }),
      },
      token
    );

    return res;
  },

  /**
   * Customer rejects quotation (/api/slips/:id/reject).
   */
  async rejectQuotation(
    slipId: string,
    token: string
  ): Promise<{ message: string; slip: ShoppingSlipData }> {
    if (!token) {
      throw new Error('Authentication required to reject quotation.');
    }
    if (!slipId) {
      throw new Error('Shopping slip ID is required.');
    }

    const res = await request(
      `/slips/${slipId}/reject`,
      {
        method: 'PATCH',
      },
      token
    );

    return res;
  },

  /**
   * Customer cancels an active shopping slip (/api/slips/:id/cancel).
   */
  async cancelSlip(
    slipId: string,
    reason: string,
    token: string
  ): Promise<{ success: boolean; message: string; data: ShoppingSlipData }> {
    if (!token) {
      throw new Error('Authentication required to cancel shopping slip.');
    }
    if (!slipId) {
      throw new Error('Shopping slip ID is required.');
    }

    return request(
      `/slips/${slipId}/cancel`,
      {
        method: 'PATCH',
        body: JSON.stringify({ reason: reason || 'Cancelled by customer' }),
      },
      token
    );
  },
};
