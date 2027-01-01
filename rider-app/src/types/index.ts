/**
 * JesFi Rider App — TypeScript Type Definitions
 * Strictly aligned with backend Order and User schemas.
 */

export interface RiderUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: 'rider';
  town: {
    id: string;
    name: string;
    district?: string;
  } | string | null;
  riderPoints?: number;
  totalDeliveries?: number;
  isActive: boolean;
}

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready_for_pickup'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface LocationCoordinates {
  lat: number;
  lng: number;
}

export interface GeoPointLocation {
  type?: string;
  coordinates?: [number, number];
  lat?: number;
  lng?: number;
}

export interface DeliveryShop {
  id: string;
  name: string;
  category?: string;
  address: string;
  phone: string;
  location?: GeoPointLocation;
}

export interface RouteStep {
  instruction: string;
  streetName?: string;
  maneuverType?: string;
  maneuverModifier?: string;
  distanceMeters: number;
  durationSeconds: number;
  location?: LocationCoordinates | null;
}

export interface OrderItem {
  product: string;
  shop?: string;
  shopName?: string;
  name: string;
  quantity: number;
  price: number;
  image?: string;
}

export interface DeliveryOrder {
  id: string;
  customerName: string;
  phone: string;
  address: string;
  deliveryLocation: LocationCoordinates;
  instructions: string;
  shop: DeliveryShop;
  shops?: DeliveryShop[];
  town: string | { id: string; name: string };
  items: OrderItem[];
  subtotal: number;
  deliveryDistanceKm?: number;
  deliveryFee: number;
  totalBeforeCoins?: number;
  coinsApplied?: number;
  coinDiscount?: number;
  couponCode?: string;
  couponDiscount?: number;
  totalAmount: number;
  status: OrderStatus;
  statusHistory: Array<{
    status: OrderStatus;
    at: string;
    actor?: string;
  }>;
  riderLocation?: (LocationCoordinates & {
    heading?: number | null;
    speed?: number | null;
    updatedAt?: string;
  }) | null;
  estimatedDeliveryAt?: string | null;
  deliveredAt?: string | null;
  pointsEarned?: number;
  payment: {
    method: 'COD' | 'UPI' | string;
    status: 'pending' | 'collected' | 'paid' | string;
    depositStatus: 'not_collected' | 'held_by_rider' | 'deposited_at_shop' | 'settled' | 'not_applicable' | string;
    razorpay?: {
      qrCodeId?: string | null;
      qrImageUrl?: string;
      qrStatus?: string;
      paymentId?: string | null;
    };
  };
  createdAt: string;
  updatedAt: string;
}

export type RiderAppTab = 'dashboard' | 'deliveries' | 'profile';
export type RiderAppScreen = 'main' | 'login' | 'delivery_details' | 'active_map';
