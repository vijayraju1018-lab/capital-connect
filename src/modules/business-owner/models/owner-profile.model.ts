import { Document, Model, Schema, Types, model } from 'mongoose';
import {
  REPRESENTATIVE_PERMISSIONS,
  RepresentativePermission,
} from '../constants/business.constants';

export interface OwnerContactInfo {
  primaryEmail: string;
  primaryPhone: string;
  alternatePhone?: string;
  whatsappNumber?: string;
}

export interface OwnerAddressInfo {
  line1: string;
  line2?: string;
  landmark?: string;
  city: string;
  district: string;
  state: string;
  pinCode: string;
  country: string;
}

export interface AuthorizedRepresentative {
  _id: Types.ObjectId;
  fullName: string;
  designation: string;
  email: string;
  phone: string;
  userId?: string;
  permissions: RepresentativePermission[];
  isActive: boolean;
  addedAt: Date;
}

export interface BusinessOwnerProfileDocument extends Document {
  ownerId: string;
  fullName: string;
  dateOfBirth?: Date;
  designation?: string;
  bio?: string;
  contact: OwnerContactInfo;
  address?: OwnerAddressInfo;
  authorizedRepresentatives: Types.DocumentArray<AuthorizedRepresentative>;
  createdAt: Date;
  updatedAt: Date;
}

const ownerContactSchema = new Schema<OwnerContactInfo>(
  {
    primaryEmail: { type: String, required: true, trim: true, lowercase: true },
    primaryPhone: { type: String, required: true, trim: true },
    alternatePhone: { type: String, trim: true },
    whatsappNumber: { type: String, trim: true },
  },
  { _id: false }
);

const ownerAddressSchema = new Schema<OwnerAddressInfo>(
  {
    line1: { type: String, required: true, trim: true },
    line2: { type: String, trim: true },
    landmark: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    district: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    pinCode: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true, default: 'India' },
  },
  { _id: false }
);

const authorizedRepresentativeSchema = new Schema<AuthorizedRepresentative>({
  fullName: { type: String, required: true, trim: true },
  designation: { type: String, required: true, trim: true },
  email: { type: String, required: true, trim: true, lowercase: true },
  phone: { type: String, required: true, trim: true },
  userId: { type: String, trim: true },
  permissions: {
    type: [String],
    enum: REPRESENTATIVE_PERMISSIONS,
    default: ['view'],
  },
  isActive: { type: Boolean, default: true, required: true },
  addedAt: { type: Date, default: () => new Date(), required: true },
});

const ownerProfileSchema = new Schema<BusinessOwnerProfileDocument>(
  {
    ownerId: { type: String, required: true, trim: true },
    fullName: { type: String, required: true, trim: true },
    dateOfBirth: { type: Date },
    designation: { type: String, trim: true },
    bio: { type: String, trim: true },
    contact: { type: ownerContactSchema, required: true },
    address: { type: ownerAddressSchema },
    authorizedRepresentatives: { type: [authorizedRepresentativeSchema], default: [] },
  },
  {
    collection: 'business_owner_profiles',
    timestamps: true,
  }
);

ownerProfileSchema.index({ ownerId: 1 }, { unique: true });
ownerProfileSchema.index({ 'authorizedRepresentatives.userId': 1 }, { sparse: true });

export const BusinessOwnerProfileModel: Model<BusinessOwnerProfileDocument> =
  model<BusinessOwnerProfileDocument>('BusinessOwnerProfile', ownerProfileSchema);
