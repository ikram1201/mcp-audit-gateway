import { createWriteStream, mkdirSync, renameSync, statSync, type WriteStream } from 'node:fs';
import { dirname } from 'node:path';
import type { AuditEvent } from '../audit/types.js';
import type { AuditSink } from './types.js';

export interface RotatingFileSinkOptions {
  path: string;
  /** Rotate when file exceeds this many bytes (default 10 MiB). */
  maxBytes?: number;
  /** Keep this many rotated files (default 3). */
  maxFiles?: number;
}

export class RotatingFileSink implements AuditSink {
  readonly name = 'rotating-file';
  private stream: WriteStream;
  private size = 0;
  private readonly maxBytes: number;
  private readonly maxFiles: number;
  private readonly path: string;

  constructor(opts: RotatingFileSinkOptions) {
    this.path = opts.path;
    this.maxBytes = opts.maxBytes ?? 10 * 1024 * 1024;
    this.maxFiles = opts.maxFiles ?? 3;
    mkdirSync(dirname(this.path), { recursive: true });
    try {
      this.size = statSync(this.path).size;
    } catch {
      this.size = 0;
    }
    this.stream = createWriteStream(this.path, { flags: 'a' });
  }

  async emit(event: AuditEvent): Promise<void> {
    const line = `${JSON.stringify(event)}\n`;
    if (this.size + Buffer.byteLength(line) > this.maxBytes) {
      await this.rotate();
    }
    await new Promise<void>((resolve, reject) => {
      this.stream.write(line, (err) => (err ? reject(err) : resolve()));
    });
    this.size += Buffer.byteLength(line);
  }

  private async rotate(): Promise<void> {
    await new Promise<void>((resolve) => this.stream.end(() => resolve()));
    for (let i = this.maxFiles - 1; i >= 1; i--) {
      const src = i === 1 ? this.path : `${this.path}.${i - 1}`;
      const dest = `${this.path}.${i}`;
      try {
        renameSync(src, dest);
      } catch {
        // missing is fine
      }
    }
    this.stream = createWriteStream(this.path, { flags: 'a' });
    this.size = 0;
  }

  async flush(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.stream.write('', (err) => (err ? reject(err) : resolve()));
    });
  }

  async close(): Promise<void> {
    await new Promise<void>((resolve) => this.stream.end(() => resolve()));
  }
}
