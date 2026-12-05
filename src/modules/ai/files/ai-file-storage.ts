/**
 * WealthOS - Isolated AI File Storage Abstraction (Phase 8.7)
 * Supports isolated local storage for development and private object storage interface for production.
 * Never exposes public file URLs.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export interface IAIFileStorage {
  upload(storageKey: string, buffer: Buffer): Promise<void>;
  download(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
}

/**
 * Development-only isolated local storage outside public/ web roots.
 */
export class LocalIsolatedFileStorage implements IAIFileStorage {
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = baseDir || path.join(os.tmpdir(), 'wealthos_ai_files');
  }

  private resolveSafePath(storageKey: string): string {
    const cleanKey = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
    const resolved = path.resolve(this.baseDir, cleanKey);
    if (!resolved.startsWith(path.resolve(this.baseDir))) {
      throw new Error('Invalid storage key path.');
    }
    return resolved;
  }

  public async upload(storageKey: string, buffer: Buffer): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    const target = this.resolveSafePath(storageKey);
    await fs.writeFile(target, buffer);
  }

  public async download(storageKey: string): Promise<Buffer> {
    const target = this.resolveSafePath(storageKey);
    return fs.readFile(target);
  }

  public async delete(storageKey: string): Promise<void> {
    const target = this.resolveSafePath(storageKey);
    await fs.rm(target, { force: true });
  }

  public async exists(storageKey: string): Promise<boolean> {
    const target = this.resolveSafePath(storageKey);
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  }
}

export function generateRandomStorageKey(ext: string): string {
  const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  return `${crypto.randomUUID()}.${safeExt}`;
}

export const defaultAIFileStorage: IAIFileStorage = new LocalIsolatedFileStorage();
