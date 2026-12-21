export type Role = 'GUEST' | 'HOST' | 'ADMIN';
export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  profilePhotoUrl?: string | null;
}
export interface Property {
  id: string;
  hostId: string;
  title: string;
  description: string;
  city: string;
  area?: string;
  roomNumber?: string;
  blockFloorDoor?: string;
  country: string;
  buildingType?: string;
  category: string;
  images: string[];
  imageSections?: Record<string, string[]>;
  checkInVideoUrl?: string | null;
  equipmentGuide?: string;
  wifiNetwork?: string;
  wifiPassword?: string;
  lockboxCode?: string;
  guestRules?: string;
  amenities: string[];
  nightlyPrice: number;
  cleaningFee: number;
  currency: string;
  guests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  latitude: number;
  longitude: number;
  timezone: string;
  bookingMode: 'INSTANT' | 'APPROVAL';
  shortTermCancellationPolicy?: 'FLEXIBLE';
  longTermCancellationPolicy?: 'FIRM_LONG_TERM';
  nonRefundableOptionEnabled?: boolean;
  nonRefundableDiscountBps?: number;
  status: string;
  rating?: number;
  reviewCount?: number;
  host?: { id: string; name: string };
}
export interface Quote {
  id: string;
  propertyId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  adults: number;
  children: number;
  infants: number;
  nights: number;
  subtotal: number;
  repeatGuestDiscount: number;
  nonRefundable?: boolean;
  nonRefundableDiscount?: number;
  shortTermCancellationPolicy?: string;
  longTermCancellationPolicy?: string;
  cancellationHours?: number;
  cleaningFee: number;
  serviceFee: number;
  tax: number;
  total: number;
  currency: string;
  expiresAt: string;
}
export interface Booking {
  id: string;
  propertyId: string;
  guestId: string;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  state: string;
  cancellationRefundAmount?: number | null;
  paymentMethod?: 'CARD' | 'OFFLINE';
  bookingMode?: 'INSTANT' | 'APPROVAL';
  approvedAt?: string | null;
  offlinePaymentReceivedAt?: string | null;
  checkedInAt?: string | null;
  checkIn: string;
  checkOut: string;
  guests: number;
  adults: number;
  children: number;
  infants: number;
  total: number;
  currency: string;
  expiresAt: string | null;
  payoutPaused?: boolean;
  payoutPauseReason?: string | null;
  payout?: { state: string } | null;
  property: Property;
  guest?: User;
  payments?: { id: string; state: string }[];
  conversation?: { id: string } | null;
  reviews?: { id: string; rating: number; body: string; source: string; authorName?: string | null; createdAt: string }[];
  guestReview?: { id: string; rating: number; body: string; createdAt: string } | null;
}
export interface Message {
  id: string;
  body: string;
  senderId: string;
  createdAt: string;
  sender: { name: string };
}
export interface Conversation {
  id: string;
  bookingId: string;
  booking: {
    property: { id: string; title: string; images: string[]; city: string; country: string };
    checkIn: string;
    checkOut: string;
    guests: number;
    total: number;
    currency: string;
    state: string;
    guest: { id: string; name: string; profilePhotoUrl?: string | null };
    host: { id: string; name: string; profilePhotoUrl?: string | null };
  };
  messages: Message[];
}
export interface ApiError {
  title: string;
  status: number;
  code: string;
  detail?: string;
  requestId?: string;
}

// Suggested locations; these are approximate city-centre pins, not property geocoding.
export const UAE_COUNTRY = 'United Arab Emirates';
export const isUae = (country: string) =>
  ['united arab emirates', 'uae', 'u.a.e.'].includes(country.trim().toLowerCase());
export const UAE_LOCATIONS = [
  {
    city: 'Dubai',
    latitude: 25.2,
    longitude: 55.27,
    areas: [
      'Dubai Marina',
      'Downtown Dubai',
      'Business Bay',
      'Jumeirah Beach Residence',
      'Palm Jumeirah',
      'Deira',
      'Bur Dubai',
      'Al Barsha',
      'Al Karama',
      'Al Quoz',
      'Jumeirah Lakes Towers',
    ],
  },
  {
    city: 'Abu Dhabi',
    latitude: 24.45,
    longitude: 54.38,
    areas: [
      'Yas Island',
      'Saadiyat Island',
      'Al Reem Island',
      'Al Maryah Island',
      'Al Khalidiyah',
      'Mohammed Bin Zayed City',
    ],
  },
  { city: 'Sharjah', latitude: 25.35, longitude: 55.42, areas: [] },
  { city: 'Ajman', latitude: 25.41, longitude: 55.51, areas: [] },
  { city: 'Ras Al Khaimah', latitude: 25.8, longitude: 55.98, areas: [] },
  { city: 'Fujairah', latitude: 25.13, longitude: 56.33, areas: [] },
  { city: 'Umm Al Quwain', latitude: 25.56, longitude: 55.55, areas: [] },
  { city: 'Al Ain', latitude: 24.21, longitude: 55.74, areas: [] },
] as const;

export interface ItineraryActivity {
  id?: string;
  position?: number;
  time: string;
  title: string;
  description: string;
  location: string;
  durationMinutes?: number | null;
}
export interface ItineraryDay {
  id?: string;
  dayNumber?: number;
  title: string;
  description: string;
  activities: ItineraryActivity[];
}
export interface Itinerary {
  id: string;
  title: string;
  summary: string;
  destination: string;
  country: string;
  coverImage: string | null;
  visibility: 'PUBLIC' | 'BOOKING';
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  bookingId: string | null;
  version: number;
  days: ItineraryDay[];
  publishedAt: string | null;
  updatedAt: string;
  booking?: {
    id: string;
    property: { title: string };
    guest: { name: string; email: string };
    checkIn: string;
    checkOut: string;
  } | null;
}

export type ItinerarySummary = Omit<Itinerary, 'days'> & { dayCount: number };
