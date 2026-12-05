import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IAIRateLimitWindow {
  userId: mongoose.Types.ObjectId;
  windowKey: string;
  count: number;
  ownerToken?: string | null;
  expiresAt: Date;
}

export interface AIRateLimitWindowDocument
  extends IAIRateLimitWindow,
    Document {}

const AIRateLimitWindowSchema = new Schema<AIRateLimitWindowDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    windowKey: {
      type: String,
      required: true,
      trim: true,
    },
    count: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    ownerToken: {
      type: String,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    collection: 'ai_rate_limit_windows',
  }
);

AIRateLimitWindowSchema.index(
  { userId: 1, windowKey: 1 },
  { unique: true }
);
AIRateLimitWindowSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

export const AIRateLimitWindow: Model<AIRateLimitWindowDocument> =
  mongoose.models.AIRateLimitWindow ||
  mongoose.model<AIRateLimitWindowDocument>(
    'AIRateLimitWindow',
    AIRateLimitWindowSchema
  );
