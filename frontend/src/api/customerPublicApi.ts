import { type ApiErrorBody, ApiRequestError } from '../types/auth';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

async function apiFetch<T>(
  path: string,
  accessToken?: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });
  const json = (await res.json().catch(() => ({}))) as { data?: T } & Partial<ApiErrorBody>;
  if (!res.ok) {
    throw new ApiRequestError(res.status, json);
  }
  return json.data as T;
}

export interface DirectoryBusinessCard {
  businessId: string;
  slug: string;
  displayName: string;
  tagline?: string;
  logoUrl?: string;
  coverImageUrl?: string;
  categoryName: string;
  city: string;
  district: string;
  state: string;
  isVerified: boolean;
  serviceCount: number;
  productCount: number;
  servicesPreview: string[];
  publishedAt?: string;
}

export interface PublicBusinessWebsite {
  businessId: string;
  slug: string;
  displayName: string;
  tagline?: string;
  categoryName: string;
  isVerified: boolean;
  logoUrl?: string;
  coverImageUrl?: string;
  heroHeadline?: string;
  heroSubheadline?: string;
  aboutText?: string;
  highlights: string[];
  services: Array<{ name: string; description?: string; priceHint?: string }>;
  products: Array<{
    name: string;
    description?: string;
    unit?: string;
    priceHint?: string;
    imageUrl?: string;
  }>;
  gallery: Array<{
    mediaType: 'PHOTO' | 'VIDEO';
    url: string;
    caption?: string;
    sortOrder: number;
  }>;
  contact: {
    addressLine?: string;
    city: string;
    district: string;
    state: string;
    pincode?: string;
    mapUrl?: string;
    phone?: string;
    whatsappNumber?: string;
    email?: string;
  };
  openingHours: Array<{ day: string; open: string; close: string; closed: boolean }>;
  seo: {
    title: string;
    description: string;
    ogImageUrl: string | null;
    canonicalPath: string;
  };
  schemaOrg: Record<string, unknown>;
}

export interface CustomerEnquiryItem {
  _id: string;
  enquiryCode: string;
  businessId: string;
  websiteSlug: string;
  customerName: string;
  customerEmail: string;
  enquiryType: string;
  preferredDate?: string;
  subject: string;
  message: string;
  status: string;
  messages: Array<{ senderRole: string; body: string; createdAt: string }>;
  ownerUnread: boolean;
  customerUnread: boolean;
  createdAt: string;
}

export interface CustomerProfileBundle {
  profile: {
    phone: string;
    preferredState: string;
    preferredDistrict: string;
    preferredCity: string;
  };
  savedBusinesses: Array<{
    businessId: string;
    slug: string;
    displayName: string;
    tagline?: string;
    city: string;
    district: string;
    state: string;
  }>;
  recentSearches: Array<{
    query: string;
    category?: string;
    city?: string;
    district?: string;
    searchedAt: string;
  }>;
  notifications: Array<{
    id: string;
    title: string;
    message: string;
    enquiryId?: string;
    read: boolean;
    createdAt: string;
  }>;
}

export interface SupportTicketSummary {
  id: string;
  ticketCode: string;
  category: string;
  subject: string;
  description: string;
  priority: string;
  status: string;
  responses: Array<{ authorRole: string; message: string; createdAt: string }>;
  createdAt: string;
}

export interface OwnerWebsiteConfig {
  _id: string;
  slug: string;
  status: 'DRAFT' | 'PUBLISHED' | 'UNPUBLISHED';
  publishedAt?: string;
  displayName: string;
  tagline?: string;
  logoUrl?: string;
  coverImageUrl?: string;
  heroHeadline?: string;
  heroSubheadline?: string;
  aboutText?: string;
  highlights: string[];
  services: Array<{ name: string; description?: string; priceHint?: string }>;
  products: Array<{
    name: string;
    description?: string;
    unit?: string;
    priceHint?: string;
    imageUrl?: string;
  }>;
  gallery: Array<{
    mediaType: 'PHOTO' | 'VIDEO';
    url: string;
    caption?: string;
    sortOrder: number;
  }>;
  addressLine?: string;
  city: string;
  district: string;
  state: string;
  pincode?: string;
  mapUrl?: string;
  phone?: string;
  whatsappNumber?: string;
  email?: string;
  openingHours: Array<{ day: string; open: string; close: string; closed: boolean }>;
  seoTitle?: string;
  seoDescription?: string;
}

export interface OwnerWebsiteAnalytics {
  visits: {
    total: number;
    last30Days: number;
    bySection: Array<{ section: string; count: number }>;
  };
  enquiries: {
    total: number;
    newCount: number;
    respondedCount: number;
    scheduledCount: number;
    closedCount: number;
  };
}

export const customerPublicApi = {
  searchDirectory: async (query = '') => {
    const res = await fetch(`${API_BASE}/api/v1/public/directory${query ? `?${query}` : ''}`, {
      credentials: 'include',
    });
    const json = (await res.json().catch(() => ({}))) as {
      data?:
        | DirectoryBusinessCard[]
        | {
            businesses: DirectoryBusinessCard[];
            pagination: { total: number; page: number; totalPages: number };
          };
      meta?: { pagination?: { total: number; page: number; totalPages: number } };
    } & Partial<ApiErrorBody>;
    if (!res.ok) throw new ApiRequestError(res.status, json);

    if (Array.isArray(json.data)) {
      const normalized = json.data.map((b) => ({
        ...b,
        categoryName:
          b.categoryName ??
          ((b as unknown as { category?: string }).category ?? 'Local Business'),
        serviceCount: b.serviceCount ?? b.servicesPreview?.length ?? 0,
        productCount: b.productCount ?? 0,
      }));
      return {
        businesses: normalized,
        pagination: json.meta?.pagination ?? {
          total: normalized.length,
          page: 1,
          totalPages: 1,
        },
      };
    }

    return (
      json.data ?? {
        businesses: [],
        pagination: { total: 0, page: 1, totalPages: 1 },
      }
    );
  },

  getPublicWebsite: (slug: string, section = 'HOME') =>
    apiFetch<{ website: PublicBusinessWebsite }>(
      `/api/v1/public/businesses/${encodeURIComponent(slug)}?section=${encodeURIComponent(section)}`,
    ),

  submitPublicEnquiry: (
    slug: string,
    payload: {
      customerName: string;
      customerEmail: string;
      customerPhone?: string;
      enquiryType: string;
      preferredDate?: string;
      subject: string;
      message: string;
    },
  ) =>
    apiFetch<{ enquiry: { id: string; enquiryCode: string; status: string } }>(
      `/api/v1/public/businesses/${encodeURIComponent(slug)}/enquiries`,
      undefined,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  getCustomerProfile: (token: string) =>
    apiFetch<CustomerProfileBundle>('/api/v1/customer/profile', token),

  updateCustomerProfile: (
    token: string,
    payload: {
      phone?: string;
      preferredState?: string;
      preferredDistrict?: string;
      preferredCity?: string;
    },
  ) =>
    apiFetch('/api/v1/customer/profile', token, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  saveBusiness: (token: string, businessId: string) =>
    apiFetch(`/api/v1/customer/saved-businesses/${businessId}`, token, { method: 'POST' }),

  unsaveBusiness: (token: string, businessId: string) =>
    apiFetch(`/api/v1/customer/saved-businesses/${businessId}`, token, { method: 'DELETE' }),

  recordSearch: (
    token: string,
    payload: { query: string; category?: string; city?: string; district?: string },
  ) =>
    apiFetch('/api/v1/customer/recent-searches', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitCustomerEnquiry: (
    token: string,
    payload: {
      businessId: string;
      enquiryType: string;
      preferredDate?: string;
      subject: string;
      message: string;
    },
  ) =>
    apiFetch<{ enquiry: CustomerEnquiryItem }>('/api/v1/customer/enquiries', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listCustomerEnquiries: (token: string) =>
    apiFetch<{ enquiries: CustomerEnquiryItem[] }>('/api/v1/customer/enquiries', token),

  replyCustomerEnquiry: (token: string, enquiryId: string, body: string) =>
    apiFetch<{ enquiry: CustomerEnquiryItem }>(
      `/api/v1/customer/enquiries/${enquiryId}/reply`,
      token,
      { method: 'POST', body: JSON.stringify({ body }) },
    ),

  listSupportTickets: (token: string) =>
    apiFetch<{ tickets: SupportTicketSummary[] }>('/api/v1/support/tickets', token),

  createSupportTicket: (
    token: string,
    payload: { category: string; subject: string; description: string; priority: string },
  ) =>
    apiFetch<{ ticket: SupportTicketSummary }>('/api/v1/support/tickets', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Owner Website Builder (Authoritative Root Backend /api/v1/business-owner)
  getOwnerWebsite: (token: string, businessId: string) =>
    apiFetch<{ website: OwnerWebsiteConfig | null; defaultSlug: string; publicPath: string }>(
      `/api/v1/business-owner/businesses/${businessId}/website`,
      token,
    ),

  saveOwnerWebsite: (token: string, businessId: string, payload: Record<string, unknown>) =>
    apiFetch<{ website: OwnerWebsiteConfig; publicPath: string }>(
      `/api/v1/business-owner/businesses/${businessId}/website`,
      token,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),

  publishOwnerWebsite: (token: string, businessId: string) =>
    apiFetch<{ website: OwnerWebsiteConfig; publicPath: string }>(
      `/api/v1/business-owner/businesses/${businessId}/website/publish`,
      token,
      { method: 'POST' },
    ),

  unpublishOwnerWebsite: (token: string, businessId: string) =>
    apiFetch<{ website: OwnerWebsiteConfig }>(
      `/api/v1/business-owner/businesses/${businessId}/website/unpublish`,
      token,
      { method: 'POST' },
    ),

  getOwnerWebsiteAnalytics: (token: string, businessId: string) =>
    apiFetch<OwnerWebsiteAnalytics>(
      `/api/v1/business-owner/businesses/${businessId}/website/analytics`,
      token,
    ),

  listOwnerEnquiries: (token: string, businessId: string) =>
    apiFetch<{ enquiries: CustomerEnquiryItem[] }>(
      `/api/v1/business-owner/businesses/${businessId}/enquiries`,
      token,
    ),

  respondOwnerEnquiry: (
    token: string,
    businessId: string,
    enquiryId: string,
    body: string,
    status: string,
  ) =>
    apiFetch<{ enquiry: CustomerEnquiryItem }>(
      `/api/v1/business-owner/businesses/${businessId}/enquiries/${enquiryId}/respond`,
      token,
      { method: 'POST', body: JSON.stringify({ body, status }) },
    ),
};
