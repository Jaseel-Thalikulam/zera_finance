/**
 * WealthOS - S3-Compatible Private Object Storage Adapter (Phase 8.11.1)
 * Implements IAIFileStorage for staging/production multi-instance deployments
 * (AWS S3, Cloudflare R2, MinIO) using AWS Signature V4 over Node crypto + fetch.
 * Never exposes public URLs or allows path traversal.
 */

import crypto from 'node:crypto';
import path from 'node:path';
import { defaultAIFileStorage, IAIFileStorage } from './ai-file-storage';

export interface S3StorageConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  keyPrefix?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

export class S3CompatibleAIFileStorage implements IAIFileStorage {
  private readonly endpointUrl: URL;
  private readonly bucket: string;
  private readonly region: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly keyPrefix: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: S3StorageConfig) {
    if (!config.endpoint?.trim()) {
      throw new Error('AI_FILE_S3_ENDPOINT is required for S3-compatible storage.');
    }
    if (!config.bucket?.trim()) {
      throw new Error('AI_FILE_S3_BUCKET is required for S3-compatible storage.');
    }
    if (!config.accessKeyId?.trim() || !config.secretAccessKey?.trim()) {
      throw new Error(
        'AI_FILE_S3_ACCESS_KEY_ID and AI_FILE_S3_SECRET_ACCESS_KEY are required.'
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(config.endpoint.trim());
    } catch {
      throw new Error('AI_FILE_S3_ENDPOINT is not a valid URL.');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('AI_FILE_S3_ENDPOINT must use http or https.');
    }

    this.endpointUrl = parsed;
    this.bucket = config.bucket.trim();
    this.region = config.region?.trim() || 'auto';
    this.accessKeyId = config.accessKeyId.trim();
    this.secretAccessKey = config.secretAccessKey.trim();
    this.keyPrefix = (config.keyPrefix ?? 'ai-files').replace(/^\/+|\/+$/g, '');
    this.timeoutMs =
      typeof config.timeoutMs === 'number' && config.timeoutMs > 0
        ? config.timeoutMs
        : 30000;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private sanitizeObjectKey(storageKey: string): string {
    const clean = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!clean || clean === '.' || clean === '..') {
      throw new Error('Invalid storage key.');
    }
    return this.keyPrefix ? `${this.keyPrefix}/${clean}` : clean;
  }

  private buildObjectUrl(objectKey: string): URL {
    const base = new URL(this.endpointUrl.toString());
    const cleanPath = base.pathname.replace(/\/+$/, '');
    base.pathname = `${cleanPath}/${encodeURIComponent(this.bucket)}/${objectKey
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
    return base;
  }

  private signHeaders(
    method: 'PUT' | 'GET' | 'DELETE' | 'HEAD',
    url: URL,
    payloadHash: string,
    extraHeaders: Record<string, string> = {}
  ): Record<string, string> {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);

    const headers: Record<string, string> = {
      host: url.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      ...extraHeaders,
    };

    const sortedKeys = Object.keys(headers)
      .map((k) => k.toLowerCase())
      .sort();
    const lowerMap = Object.fromEntries(
      Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v.trim()])
    );

    const canonicalHeaders = sortedKeys
      .map((k) => `${k}:${lowerMap[k]}\n`)
      .join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
      method,
      url.pathname,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${this.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto
      .createHmac('sha256', kSigning)
      .update(stringToSign)
      .digest('hex');

    headers.Authorization = `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return headers;
  }

  public async upload(storageKey: string, buffer: Buffer): Promise<void> {
    const key = this.sanitizeObjectKey(storageKey);
    const url = this.buildObjectUrl(key);
    const payloadHash = sha256Hex(buffer);
    const headers = this.signHeaders('PUT', url, payloadHash, {
      'content-type': 'application/octet-stream',
      'content-length': String(buffer.length),
    });

      const response = await this.fetchWithTimeout(url.toString(), {
        method: 'PUT',
        headers,
        body: new Uint8Array(buffer),
      });

      if(!response.ok) {
        throw new Error(`S3 storage upload failed with HTTP ${response.status}.`);
  }
}

  public async download(storageKey: string): Promise < Buffer > {
  const key = this.sanitizeObjectKey(storageKey);
  const url = this.buildObjectUrl(key);
  const payloadHash = sha256Hex('');
  const headers = this.signHeaders('GET', url, payloadHash);

    const response = await this.fetchWithTimeout(url.toString(), {
      method: 'GET',
      headers,
    });

    if(!response.ok) {
  throw new Error(`S3 storage download failed with HTTP ${response.status}.`);
}

const ab = await response.arrayBuffer();
return Buffer.from(ab);
  }

  public async delete (storageKey: string): Promise < void> {
  const key = this.sanitizeObjectKey(storageKey);
  const url = this.buildObjectUrl(key);
  const payloadHash = sha256Hex('');
  const headers = this.signHeaders('DELETE', url, payloadHash);

    const response = await this.fetchWithTimeout(url.toString(), {
      method: 'DELETE',
      headers,
    });

    if(!response.ok && response.status !== 404) {
  throw new Error(`S3 storage delete failed with HTTP ${response.status}.`);
}
  }

  public async exists(storageKey: string): Promise < boolean > {
  const key = this.sanitizeObjectKey(storageKey);
  const url = this.buildObjectUrl(key);
  const payloadHash = sha256Hex('');
  const headers = this.signHeaders('HEAD', url, payloadHash);

    const response = await this.fetchWithTimeout(url.toString(), {
      method: 'HEAD',
      headers,
    });

    if(response.status === 404) {
  return false;
}
if (!response.ok) {
  throw new Error(`S3 storage existence check failed with HTTP ${response.status}.`);
}
return true;
  }
}

export function resolveAIFileStorage(
  env: Record<string, string | undefined> = process.env
): IAIFileStorage {
  const backend = env.AI_FILE_STORAGE_BACKEND?.trim().toLowerCase();
  const endpoint = env.AI_FILE_S3_ENDPOINT?.trim();
  const bucket = env.AI_FILE_S3_BUCKET?.trim();
  const accessKeyId = env.AI_FILE_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.AI_FILE_S3_SECRET_ACCESS_KEY?.trim();

  if (backend === 's3' || (endpoint && bucket && accessKeyId && secretAccessKey)) {
    return new S3CompatibleAIFileStorage({
      endpoint: endpoint || '',
      bucket: bucket || '',
      region: env.AI_FILE_S3_REGION?.trim() || 'auto',
      accessKeyId: accessKeyId || '',
      secretAccessKey: secretAccessKey || '',
      keyPrefix: env.AI_FILE_S3_PREFIX?.trim() || 'ai-files',
    });
  }

  return defaultAIFileStorage;
}

export function getAIFileStorageStatus(
  env: Record<string, string | undefined> = process.env
): { backend: 's3' | 'local-isolated'; multiInstanceReady: boolean } {
  const backend = env.AI_FILE_STORAGE_BACKEND?.trim().toLowerCase();
  const hasS3Creds = Boolean(
    env.AI_FILE_S3_ENDPOINT?.trim() &&
    env.AI_FILE_S3_BUCKET?.trim() &&
    env.AI_FILE_S3_ACCESS_KEY_ID?.trim() &&
    env.AI_FILE_S3_SECRET_ACCESS_KEY?.trim()
  );

  if (backend === 's3' || hasS3Creds) {
    return { backend: 's3', multiInstanceReady: true };
  }
  return { backend: 'local-isolated', multiInstanceReady: false };
}
