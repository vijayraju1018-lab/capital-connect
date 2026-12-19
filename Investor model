
import mongoose, { Schema, Document } from "mongoose";

export interface IInvestor extends Document {
  userId: mongoose.Types.ObjectId;
  fullName: string;
  investorType: "INDIVIDUAL" | "INSTITUTIONAL";
  mobileNumber?: string;
  country: string;
  state?: string;
  city?: string;
  investmentExperience?: string;
  riskProfile: "LOW" | "MEDIUM" | "HIGH";
  preferredIndustries: string[];
  preferredInvestmentRange?: {
    min: number;
    max: number;
    currency: string;
  };
  kycStatus:
    | "NOT_STARTED"
    | "PENDING"
    | "UNDER_REVIEW"
    | "ACTION_REQUIRED"
    | "VERIFIED"
    | "REJECTED"
    | "EXPIRED";
  isActive: boolean;
}

const InvestorSchema = new Schema<IInvestor>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      required: true,
      unique: true,
      index: true
    },

    fullName: {
      type: String,
      required: true,
      trim: true
    },

    investorType: {
      type: String,
      enum: ["INDIVIDUAL", "INSTITUTIONAL"],
      default: "INDIVIDUAL"
    },

    mobileNumber: String,

    country: {
      type: String,
      required: true,
      default: "India"
    },

    state: String,
    city: String,
    investmentExperience: String,

    riskProfile: {
      type: String,
      enum: ["LOW", "MEDIUM", "HIGH"],
      default: "MEDIUM"
    },

    preferredIndustries: {
      type: [String],
      default: []
    },

    preferredInvestmentRange: {
      min: Number,
      max: Number,
      currency: {
        type: String,
        default: "INR"
      }
    },

    kycStatus: {
      type: String,
      enum: [
        "NOT_STARTED",
        "PENDING",
        "UNDER_REVIEW",
        "ACTION_REQUIRED",
        "VERIFIED",
        "REJECTED",
        "EXPIRED"
      ],
      default: "NOT_STARTED"
    },

    isActive: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

export default mongoose.model<IInvestor>(
  "Investor",
  InvestorSchema
);
