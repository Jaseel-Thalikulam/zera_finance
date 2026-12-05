/**
 * WealthOS - Temporary Isolated Audio Storage (Phase 8.8)
 * Stores temporary audio strictly outside public/ directories and guarantees cleanup
 * after both successful and failed transcription requests.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export class TempAudioStorage {
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = baseDir || path.join(os.tmpdir(), 'wealthos_ai_voice_tmp');
  }

  public getBaseDir(): string {
    return this.baseDir;
  }

  private resolveSafePath(fileName: string): string {
    const cleanName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const resolved = path.resolve(this.baseDir, cleanName);
    if (!resolved.startsWith(path.resolve(this.baseDir))) {
      throw new Error('Invalid temporary audio path.');
    }
    return resolved;
  }

  public async writeTempAudio(buffer: Buffer, extension: string): Promise<string> {
    await fs.mkdir(this.baseDir, { recursive: true });
    const safeExt = extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
    const fileName = `${crypto.randomUUID()}.${safeExt}`;
    const target = this.resolveSafePath(fileName);
    await fs.writeFile(target, buffer);
    return target;
  }

  public async deleteTempAudio(filePath: string): Promise<void> {
    if (!filePath) return;
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(path.resolve(this.baseDir))) {
      return;
    }
    await fs.rm(resolved, { force: true }).catch(() => undefined);
  }

  public async exists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  public async reconcileStaleFiles(maxAgeMs = 5 * 60 * 1000): Promise<number> {
    try {
      const entries = await fs.readdir(this.baseDir, { withFileTypes: true });
      const cutoff = Date.now() - maxAgeMs;
      let removed = 0;
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const full = path.join(this.baseDir, entry.name);
        const stat = await fs.stat(full).catch(() => null);
        if (stat && stat.mtimeMs <= cutoff) {
          await fs.rm(full, { force: true }).catch(() => undefined);
          removed++;
        }
      }
      return removed;
    } catch {
      return 0;
    }
  }
}

export const defaultTempAudioStorage = new TempAudioStorage();
