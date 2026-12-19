import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface UserProfileDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  phoneNumber?: string;
  bio?: string;
  preferredLanguage: string;
  state: string;
  district?: string;
  avatarUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

const userProfileSchema = new Schema<UserProfileDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    phoneNumber: { type: String, trim: true, maxlength: 20 },
    bio: { type: String, trim: true, maxlength: 500 },
    preferredLanguage: { type: String, trim: true, default: 'en-IN', maxlength: 16 },
    state: { type: String, trim: true, default: 'Andhra Pradesh', maxlength: 80 },
    district: { type: String, trim: true, maxlength: 80 },
    avatarUrl: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true, collection: 'user_profiles' },
);

export const UserProfileModel =
  (mongoose.models.UserProfile as mongoose.Model<UserProfileDoc> | undefined) ??
  mongoose.model<UserProfileDoc>('UserProfile', userProfileSchema);

export interface UserAddressDoc extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  label: 'HOME' | 'OFFICE' | 'PLANT' | 'REGISTERED' | 'OTHER';
  line1: string;
  line2?: string;
  city: string;
  district: string;
  state: string;
  postalCode: string;
  country: string;
  isPrimary: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const userAddressSchema = new Schema<UserAddressDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    label: {
      type: String,
      enum: ['HOME', 'OFFICE', 'PLANT', 'REGISTERED', 'OTHER'],
      required: true,
      default: 'OFFICE',
    },
    line1: { type: String, required: true, trim: true, maxlength: 200 },
    line2: { type: String, trim: true, maxlength: 200 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    district: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, default: 'Andhra Pradesh', maxlength: 80 },
    postalCode: {
      type: String,
      required: true,
      trim: true,
      match: /^[1-9][0-9]{5}$/,
    },
    country: { type: String, required: true, trim: true, default: 'India', maxlength: 60 },
    isPrimary: { type: Boolean, required: true, default: false },
  },
  { timestamps: true, collection: 'user_addresses' },
);

userAddressSchema.index({ userId: 1, isPrimary: 1 });

export const UserAddressModel =
  (mongoose.models.UserAddress as mongoose.Model<UserAddressDoc> | undefined) ??
  mongoose.model<UserAddressDoc>('UserAddress', userAddressSchema);
