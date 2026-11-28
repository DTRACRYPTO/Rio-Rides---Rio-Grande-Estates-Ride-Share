export type RideZone = 'veguita' | 'belen' | 'albuquerque';

export type PaymentMethod =
  | 'paypal'
  | 'cashapp'
  | 'cash_stripe_deposit'
  | 'stripe_card'
  | 'stripe_recurring';

export type RideStatus =
  | 'requested'
  | 'accepted'
  | 'en_route'
  | 'arrived'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: 'rider' | 'driver';
  phone?: string;
  phoneVerified?: boolean;
  phoneVerifiedAt?: string;
  tosAccepted?: boolean;
  tosVersion?: string;
  tosAcceptedAt?: string;
  preferredPayment?: PaymentMethod;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriverProfile {
  driverId: string;
  name: string;
  vehicleModel: string;
  vehiclePlate: string;
  avatarUrl?: string;
  homeZone: RideZone;
  ratingAvg: number;
  ratingCount: number;
  isOnline: boolean;
  currentLat: number;
  currentLng: number;
  updatedAt?: unknown;
}

export interface DriverSchedule {
  scheduleId: string;
  driverId: string;
  driverName: string;
  zone: RideZone | 'all';
  dateStr: string;
  startTime: string;
  endTime: string;
  seatsAvailable: number;
  isRecurring: boolean;
  status: 'open' | 'booked' | 'cancelled';
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type RefundStatus = 'none' | 'requested' | 'refunded' | 'partial_refunded' | 'declined';

export interface RideRecord {
  rideId: string;
  riderId: string;
  riderName: string;
  riderPhotoUrl?: string;
  driverId?: string;
  driverName?: string;
  serviceType: 'ride' | 'delivery';
  zone: RideZone;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
  passengers: number;
  baseFare: number;
  extraPassengerFee: number;
  tipAmount: number;
  totalFare: number;
  paymentMethod: PaymentMethod;
  depositAmount: number;
  paymentStatus: 'pending' | 'deposit_secured' | 'paid';
  paymentReference?: string;
  scheduledFor?: string;
  status: RideStatus;
  driverLat?: number;
  driverLng?: number;
  rated: boolean;
  splitEnabled?: boolean;
  splitCode?: string;
  splitCount?: number;
  perPersonShare?: number;
  refundStatus?: RefundStatus;
  refundAmount?: number;
  refundReason?: string;
  refundReference?: string;
  refundedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RefundRecord {
  refundId: string;
  rideId: string;
  riderId: string;
  riderName: string;
  amountRequested: number;
  amountRefunded: number;
  paymentMethod: PaymentMethod;
  reason: string;
  status: Exclude<RefundStatus, 'none'>;
  refundReference?: string;
  processedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SplitInviteRecord {
  splitCode: string;
  rideId: string;
  organizerId: string;
  organizerName: string;
  zone: RideZone;
  pickupAddress: string;
  dropoffAddress: string;
  passengers: number;
  splitCount: number;
  totalFare: number;
  perPersonShare: number;
  joinedCount: number;
  status: 'active' | 'closed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SplitShareRecord {
  shareId: string;
  rideId: string;
  splitCode: string;
  organizerId: string;
  userId: string;
  riderName: string;
  amountOwed: number;
  paymentMethod: PaymentMethod;
  paymentStatus: 'pending' | 'paid';
  paymentReference?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EncryptedMessageRecord {
  messageId: string;
  rideId: string;
  senderId: string;
  senderName: string;
  ciphertext: string;
  iv: string;
  ttlSeconds: number;
  expiresAtMs: number;
  createdAt?: unknown;
}

export interface DriverRatingRecord {
  ratingId: string;
  rideId: string;
  riderId: string;
  driverId: string;
  stars: number;
  tags: string[];
  comment?: string;
  extraTipAmount: number;
  createdAt?: unknown;
}

export interface DriverTelemetry {
  driverId: string;
  driverName: string;
  lat: number;
  lng: number;
  heading: number;
  speedMph: number;
  rideId?: string;
  updatedAt: number;
}

export interface ZonePreset {
  id: RideZone;
  label: string;
  shortLabel: string;
  basePrice: number;
  extraPerPerson: number;
  summary: string;
  defaultDropoff: {
    address: string;
    lat: number;
    lng: number;
  };
}

export const VEGUITA_CENTER = {lat: 34.4848, lng: -106.7623};

export const LOCAL_PICKUP_PRESETS = [
  {
    label: 'Rio Grande Estates (Veguita, NM)',
    address: 'Rio Grande Estates Subdivision, Veguita, NM 87062',
    lat: 34.4962,
    lng: -106.7318,
  },
  {
    label: 'Veguita Post Office & NM-304',
    address: '1120 NM-304, Veguita, NM 87062',
    lat: 34.4848,
    lng: -106.7623,
  },
  {
    label: 'Bernardo / US-60 Junction',
    address: 'US-60 & I-25 Exit 175, Bernardo, NM 87062',
    lat: 34.4165,
    lng: -106.8352,
  },
  {
    label: 'Bosque / Sabinal NM-116',
    address: 'NM-116, Bosque, NM 87006',
    lat: 34.5529,
    lng: -106.7694,
  },
];

export const ZONE_PRESETS: Record<RideZone, ZonePreset> = {
  veguita: {
    id: 'veguita',
    label: 'Anywhere in Veguita & Rio Grande Estates',
    shortLabel: 'Veguita Local',
    basePrice: 25,
    extraPerPerson: 5,
    summary: '$25 first rider · +$5 each additional rider',
    defaultDropoff: {
      address: 'Veguita Community Center & NM-304, Veguita, NM 87062',
      lat: 34.4875,
      lng: -106.7604,
    },
  },
  belen: {
    id: 'belen',
    label: 'Belen & Jarales Corridor',
    shortLabel: 'To Belen',
    basePrice: 55,
    extraPerPerson: 5,
    summary: '$55 first rider · +$5 each additional rider',
    defaultDropoff: {
      address: 'Belen Rail Runner Station, Belen, NM 87002',
      lat: 34.6612,
      lng: -106.7678,
    },
  },
  albuquerque: {
    id: 'albuquerque',
    label: 'Albuquerque Metro & Sunport',
    shortLabel: 'To Albuquerque',
    basePrice: 120,
    extraPerPerson: 5,
    summary: '$120 first rider · +$5 each additional rider',
    defaultDropoff: {
      address: 'Albuquerque International Sunport, Albuquerque, NM 87106',
      lat: 35.0402,
      lng: -106.6091,
    },
  },
};

export function calculateRioFare(zone: RideZone, passengers: number, tipAmount: number) {
  const safePassengers = Math.max(1, Math.min(6, Math.round(passengers)));
  const safeTip = Math.max(0, Math.min(500, Math.round(tipAmount * 100) / 100));
  const baseFare = ZONE_PRESETS[zone].basePrice;
  const extraPassengerFee = (safePassengers - 1) * 5;
  const totalFare = Math.round((baseFare + extraPassengerFee + safeTip) * 100) / 100;
  return {
    baseFare,
    extraPassengerFee,
    tipAmount: safeTip,
    totalFare,
  };
}

export function calculateSplitShare(totalFare: number, splitCount: number) {
  const safeCount = Math.max(2, Math.min(6, Math.round(splitCount)));
  const perPersonShare = Math.round((totalFare / safeCount) * 100) / 100;
  const organizerShare =
    Math.round((totalFare - perPersonShare * (safeCount - 1)) * 100) / 100;
  return {
    splitCount: safeCount,
    perPersonShare,
    organizerShare,
  };
}

export function buildSplitInviteUrl(rideId: string, splitCode: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/?split_ride=${encodeURIComponent(rideId)}&code=${encodeURIComponent(splitCode)}`;
}

export const PAYPAL_RECIPIENT = 'aussiesafexfan@protonmail.com';
export const CASHAPP_TAG = '$Safeth';
export const STRIPE_DEPOSIT_AMOUNT = 10;
export const SOLE_DRIVER_EMAIL = 'cynthiapustelak3@gmail.com';
export const CURRENT_TOS_VERSION = '2026-11-27-own-risk-v1';
