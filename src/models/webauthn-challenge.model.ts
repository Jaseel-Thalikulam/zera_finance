/**
 * WealthOS - WebAuthn Challenge Model
 * Stores short-lived single-use cryptographic challenges with MongoDB TTL expiration.
 */

import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export type WebAuthnChallengeType = 'registration' | 'authentication';

export interface IWebAuthnChallenge {
  _id: Types.ObjectId;
  challenge: string;
  type: WebAuthnChallengeType;
  userId?: Types.ObjectId;
  expiresAt: Date;
  createdAt: Date;
}

export interface WebAuthnChallengeDocument extends Omit<IWebAuthnChallenge, '_id'>, Document {}

const WebAuthnChallengeSchema = new Schema<WebAuthnChallengeDocument>(
  {
    challenge: {
      type: String,
      required: [true, 'Challenge is required'],
      unique: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['registration', 'authentication'],
      required: [true, 'Challenge type is required'],
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
      index: true,
    },
    expiresAt: {
      type: Date,
      required: [true, 'Expiration date is required'],
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'webauthn_challenges',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// TTL index: MongoDB automatically purges expired challenges
WebAuthnChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const WebAuthnChallenge: Model<WebAuthnChallengeDocument> =
  mongoose.models.WebAuthnChallenge ||
  mongoose.model<WebAuthnChallengeDocument>('WebAuthnChallenge', WebAuthnChallengeSchema);
