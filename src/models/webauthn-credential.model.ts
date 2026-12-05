/**
 * WealthOS - WebAuthn Credential Model
 * Stores registered FIDO2/WebAuthn platform authenticator credentials per user.
 */

import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export interface IWebAuthnCredential {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  credentialId: string;
  publicKey: string;
  counter: number;
  deviceName: string;
  transports: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface WebAuthnCredentialDocument extends Omit<IWebAuthnCredential, '_id'>, Document {}

const WebAuthnCredentialSchema = new Schema<WebAuthnCredentialDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    credentialId: {
      type: String,
      required: [true, 'Credential ID is required'],
      unique: true,
      index: true,
      trim: true,
    },
    publicKey: {
      type: String,
      required: [true, 'Public key is required'],
    },
    counter: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    deviceName: {
      type: String,
      required: [true, 'Device name is required'],
      trim: true,
      maxlength: 120,
    },
    transports: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: 'webauthn_credentials',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        delete ret.publicKey;
        return ret;
      },
    },
  }
);

WebAuthnCredentialSchema.index({ userId: 1, createdAt: -1 });

export const WebAuthnCredential: Model<WebAuthnCredentialDocument> =
  mongoose.models.WebAuthnCredential ||
  mongoose.model<WebAuthnCredentialDocument>('WebAuthnCredential', WebAuthnCredentialSchema);
