import mongoose, { Schema, type Document, type Types } from 'mongoose';

// 1. BusinessWebsite (Publicly approved website content only — NEVER private financials/docs)
export const WEBSITE_STATUSES = ['DRAFT', 'PUBLISHED', 'UNPUBLISHED'] as const;
export type WebsiteStatus = (typeof WEBSITE_STATUSES)[number];

export interface BusinessWebsiteDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  slug: string;
  status: WebsiteStatus;
  publishedAt?: Date;
  displayName: string;
  tagline?: string;
  logoUrl?: string;
  coverImageUrl?: string;
  heroHeadline?: string;
  heroSubheadline?: string;
  aboutText?: string;
  highlights: string[];
  services: Array<{
    name: string;
    description?: string;
    priceHint?: string;
  }>;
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
  openingHours: Array<{
    day: string;
    open: string;
    close: string;
    closed: boolean;
  }>;
  seoTitle?: string;
  seoDescription?: string;
  ogImageUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

const businessWebsiteSchema = new Schema<BusinessWebsiteDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, unique: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9-]+$/,
      maxlength: 120,
    },
    status: { type: String, enum: WEBSITE_STATUSES, required: true, default: 'DRAFT' },
    publishedAt: { type: Date },
    displayName: { type: String, required: true, trim: true, minlength: 2, maxlength: 180 },
    tagline: { type: String, trim: true, maxlength: 220 },
    logoUrl: { type: String, trim: true, maxlength: 400 },
    coverImageUrl: { type: String, trim: true, maxlength: 400 },
    heroHeadline: { type: String, trim: true, maxlength: 200 },
    heroSubheadline: { type: String, trim: true, maxlength: 500 },
    aboutText: { type: String, trim: true, maxlength: 4000 },
    highlights: { type: [String], required: true, default: [] },
    services: {
      type: [
        {
          name: { type: String, required: true, trim: true, maxlength: 140 },
          description: { type: String, trim: true, maxlength: 600 },
          priceHint: { type: String, trim: true, maxlength: 80 },
        },
      ],
      required: true,
      default: [],
    },
    products: {
      type: [
        {
          name: { type: String, required: true, trim: true, maxlength: 140 },
          description: { type: String, trim: true, maxlength: 600 },
          unit: { type: String, trim: true, maxlength: 40 },
          priceHint: { type: String, trim: true, maxlength: 80 },
          imageUrl: { type: String, trim: true, maxlength: 400 },
        },
      ],
      required: true,
      default: [],
    },
    gallery: {
      type: [
        {
          mediaType: { type: String, enum: ['PHOTO', 'VIDEO'], required: true, default: 'PHOTO' },
          url: { type: String, required: true, trim: true, maxlength: 500 },
          caption: { type: String, trim: true, maxlength: 200 },
          sortOrder: { type: Number, required: true, default: 0 },
        },
      ],
      required: true,
      default: [],
    },
    addressLine: { type: String, trim: true, maxlength: 300 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    district: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, default: 'Andhra Pradesh', maxlength: 80 },
    pincode: { type: String, trim: true, maxlength: 12 },
    mapUrl: { type: String, trim: true, maxlength: 500 },
    phone: { type: String, trim: true, maxlength: 24 },
    whatsappNumber: { type: String, trim: true, maxlength: 24 },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    openingHours: {
      type: [
        {
          day: { type: String, required: true, trim: true, maxlength: 20 },
          open: { type: String, trim: true, default: '09:00', maxlength: 10 },
          close: { type: String, trim: true, default: '18:00', maxlength: 10 },
          closed: { type: Boolean, required: true, default: false },
        },
      ],
      required: true,
      default: [
        { day: 'Monday', open: '09:00', close: '18:00', closed: false },
        { day: 'Tuesday', open: '09:00', close: '18:00', closed: false },
        { day: 'Wednesday', open: '09:00', close: '18:00', closed: false },
        { day: 'Thursday', open: '09:00', close: '18:00', closed: false },
        { day: 'Friday', open: '09:00', close: '18:00', closed: false },
        { day: 'Saturday', open: '09:00', close: '14:00', closed: false },
        { day: 'Sunday', open: '09:00', close: '18:00', closed: true },
      ],
    },
    seoTitle: { type: String, trim: true, maxlength: 120 },
    seoDescription: { type: String, trim: true, maxlength: 320 },
    ogImageUrl: { type: String, trim: true, maxlength: 400 },
  },
  { timestamps: true, collection: 'business_websites' },
);

businessWebsiteSchema.index({ status: 1, state: 1, district: 1, city: 1 });
businessWebsiteSchema.index({ status: 1, updatedAt: -1 });

export const BusinessWebsiteModel =
  (mongoose.models.BusinessWebsite as mongoose.Model<BusinessWebsiteDoc> | undefined) ??
  mongoose.model<BusinessWebsiteDoc>('BusinessWebsite', businessWebsiteSchema);

// 2. WebsiteVisitEvent (Real persisted visits — never fabricated)
export interface WebsiteVisitEventDoc extends Document {
  _id: Types.ObjectId;
  websiteId: Types.ObjectId;
  businessId: Types.ObjectId;
  slug: string;
  pageSection: 'HOME' | 'ABOUT' | 'SERVICES' | 'PRODUCTS' | 'GALLERY' | 'CONTACT';
  createdAt: Date;
}

const websiteVisitEventSchema = new Schema<WebsiteVisitEventDoc>(
  {
    websiteId: { type: Schema.Types.ObjectId, ref: 'BusinessWebsite', required: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    slug: { type: String, required: true, trim: true, maxlength: 120 },
    pageSection: {
      type: String,
      enum: ['HOME', 'ABOUT', 'SERVICES', 'PRODUCTS', 'GALLERY', 'CONTACT'],
      required: true,
      default: 'HOME',
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'website_visit_events' },
);

websiteVisitEventSchema.index({ businessId: 1, createdAt: -1 });
websiteVisitEventSchema.index({ slug: 1, createdAt: -1 });

export const WebsiteVisitEventModel =
  (mongoose.models.WebsiteVisitEvent as mongoose.Model<WebsiteVisitEventDoc> | undefined) ??
  mongoose.model<WebsiteVisitEventDoc>('WebsiteVisitEvent', websiteVisitEventSchema);

// 3. CustomerActivity (Strictly isolated per customer account)
export interface CustomerActivityDoc extends Document {
  _id: Types.ObjectId;
  customerUserId: Types.ObjectId;
  phone?: string;
  preferredState: string;
  preferredDistrict?: string;
  preferredCity?: string;
  savedBusinessIds: Types.ObjectId[];
  recentSearches: Array<{
    query: string;
    category?: string;
    city?: string;
    district?: string;
    searchedAt: Date;
  }>;
  notifications: Array<{
    id: string;
    title: string;
    message: string;
    enquiryId?: string;
    read: boolean;
    createdAt: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const customerActivitySchema = new Schema<CustomerActivityDoc>(
  {
    customerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    phone: { type: String, trim: true, maxlength: 24 },
    preferredState: { type: String, required: true, default: 'Andhra Pradesh', maxlength: 80 },
    preferredDistrict: { type: String, trim: true, maxlength: 80 },
    preferredCity: { type: String, trim: true, maxlength: 80 },
    savedBusinessIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Business' }],
      required: true,
      default: [],
    },
    recentSearches: {
      type: [
        {
          query: { type: String, required: true, trim: true, maxlength: 140 },
          category: { type: String, trim: true, maxlength: 80 },
          city: { type: String, trim: true, maxlength: 80 },
          district: { type: String, trim: true, maxlength: 80 },
          searchedAt: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
    notifications: {
      type: [
        {
          id: { type: String, required: true, maxlength: 60 },
          title: { type: String, required: true, trim: true, maxlength: 160 },
          message: { type: String, required: true, trim: true, maxlength: 600 },
          enquiryId: { type: String, maxlength: 60 },
          read: { type: Boolean, required: true, default: false },
          createdAt: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
  },
  { timestamps: true, collection: 'customer_activities' },
);

export const CustomerActivityModel =
  (mongoose.models.CustomerActivity as mongoose.Model<CustomerActivityDoc> | undefined) ??
  mongoose.model<CustomerActivityDoc>('CustomerActivity', customerActivitySchema);

// 4. CustomerEnquiry (Customer <-> Business Owner enquiry & appointment workflow)
export const CUSTOMER_ENQUIRY_TYPES = [
  'GENERAL_ENQUIRY',
  'APPOINTMENT_REQUEST',
  'QUOTE_REQUEST',
] as const;

export const CUSTOMER_ENQUIRY_STATUSES = ['NEW', 'RESPONDED', 'SCHEDULED', 'CLOSED'] as const;

export interface CustomerEnquiryDoc extends Document {
  _id: Types.ObjectId;
  enquiryCode: string;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  websiteSlug: string;
  customerUserId?: Types.ObjectId;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  enquiryType: (typeof CUSTOMER_ENQUIRY_TYPES)[number];
  preferredDate?: string;
  subject: string;
  message: string;
  status: (typeof CUSTOMER_ENQUIRY_STATUSES)[number];
  messages: Array<{
    senderUserId?: Types.ObjectId;
    senderRole: 'CUSTOMER' | 'BUSINESS_OWNER' | 'GUEST';
    body: string;
    createdAt: Date;
  }>;
  ownerUnread: boolean;
  customerUnread: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const customerEnquirySchema = new Schema<CustomerEnquiryDoc>(
  {
    enquiryCode: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    websiteSlug: { type: String, required: true, trim: true, maxlength: 120 },
    customerUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    customerName: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    customerEmail: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    customerPhone: { type: String, trim: true, maxlength: 24 },
    enquiryType: {
      type: String,
      enum: CUSTOMER_ENQUIRY_TYPES,
      required: true,
      default: 'GENERAL_ENQUIRY',
    },
    preferredDate: { type: String, trim: true, maxlength: 40 },
    subject: { type: String, required: true, trim: true, minlength: 3, maxlength: 180 },
    message: { type: String, required: true, trim: true, minlength: 5, maxlength: 2500 },
    status: { type: String, enum: CUSTOMER_ENQUIRY_STATUSES, required: true, default: 'NEW' },
    messages: {
      type: [
        {
          senderUserId: { type: Schema.Types.ObjectId, ref: 'User' },
          senderRole: {
            type: String,
            enum: ['CUSTOMER', 'BUSINESS_OWNER', 'GUEST'],
            required: true,
          },
          body: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
          createdAt: { type: Date, required: true, default: () => new Date() },
        },
      ],
      required: true,
      default: [],
    },
    ownerUnread: { type: Boolean, required: true, default: true },
    customerUnread: { type: Boolean, required: true, default: false },
  },
  { timestamps: true, collection: 'customer_enquiries' },
);

customerEnquirySchema.index({ customerUserId: 1, updatedAt: -1 });
customerEnquirySchema.index({ businessId: 1, status: 1, updatedAt: -1 });
customerEnquirySchema.index({ ownerUserId: 1, status: 1, updatedAt: -1 });

export const CustomerEnquiryModel =
  (mongoose.models.CustomerEnquiry as mongoose.Model<CustomerEnquiryDoc> | undefined) ??
  mongoose.model<CustomerEnquiryDoc>('CustomerEnquiry', customerEnquirySchema);
