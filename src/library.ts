import { app } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { toMediaUrl } from './media-url';

const execFileAsync = promisify(execFile);
const localRequire = createRequire(__filename);

export interface LibraryEntry {
  path: string;
  name: string;
  lastOpenedAt: number;
  lastPosition: number;
  subtitlePath?: string;
  subtitleName?: string;
}

let cache: LibraryEntry[] | null = null;

export function resetLibraryCache(): void {
  cache = null;
}

function libraryFile(): string {
  return path.join(app.getPath('userData'), 'video-library.json');
}

function normalize(
  entry: Partial<LibraryEntry> & { path: string },
): LibraryEntry {
  return {
    path: entry.path,
    name: entry.name ?? path.basename(entry.path),
    lastOpenedAt: entry.lastOpenedAt ?? Date.now(),
    lastPosition: entry.lastPosition ?? 0,
    subtitlePath: entry.subtitlePath,
    subtitleName: entry.subtitleName,
  };
}

async function readLibrary(): Promise<LibraryEntry[]> {
  if (cache) {
    return cache;
  }
  try {
    const raw = await readFile(libraryFile(), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    cache = Array.isArray(parsed)
      ? (parsed as Array<Partial<LibraryEntry> & { path: string }>).map(
          normalize,
        )
      : [];
  } catch {
    cache = [];
  }
  return cache;
}

async function writeLibrary(entries: LibraryEntry[]): Promise<void> {
  cache = entries;
  await writeFile(libraryFile(), JSON.stringify(entries, null, 2), 'utf-8');
}

export async function listLibrary(): Promise<LibraryEntry[]> {
  const entries = await readLibrary();
  const valid: LibraryEntry[] = [];
  for (const entry of entries) {
    try {
      const info = await stat(entry.path);
      if (info.isFile()) {
        valid.push(entry);
      }
    } catch {
      // File was moved or deleted; skip it.
    }
  }
  return valid;
}

export async function addToLibrary(
  entry: Partial<LibraryEntry> & { path: string },
): Promise<LibraryEntry[]> {
  const entries = await readLibrary();
  const existing = entries.find((item) => item.path === entry.path);
  if (existing) {
    existing.name = entry.name ?? existing.name;
    existing.lastOpenedAt = entry.lastOpenedAt ?? Date.now();
    if (typeof entry.lastPosition === 'number') {
      existing.lastPosition = entry.lastPosition;
    }
    if (entry.subtitlePath !== undefined) {
      existing.subtitlePath = entry.subtitlePath;
    }
    if (entry.subtitleName !== undefined) {
      existing.subtitleName = entry.subtitleName;
    }
  } else {
    entries.unshift(normalize(entry));
  }
  await writeLibrary(entries);
  return entries;
}

export async function updateLibraryEntry(
  videoPath: string,
  patch: Partial<LibraryEntry>,
): Promise<LibraryEntry[]> {
  const entries = await readLibrary();
  const existing = entries.find((item) => item.path === videoPath);
  if (existing) {
    Object.assign(existing, patch);
    await writeLibrary(entries);
  }
  return entries;
}

export async function removeFromLibrary(
  videoPath: string,
): Promise<LibraryEntry[]> {
  const entries = (await readLibrary()).filter(
    (item) => item.path !== videoPath,
  );
  await writeLibrary(entries);
  return entries;
}

export async function getVideoThumbnail(
  videoPath: string,
): Promise<string | null> {
  try {
    const dir = path.join(app.getPath('userData'), 'thumbnails');
    await mkdir(dir, { recursive: true });
    const hash = createHash('sha1').update(videoPath).digest('hex');
    const outPath = path.join(dir, `${hash}.jpg`);
    try {
      await access(outPath);
      return toMediaUrl(outPath);
    } catch {
      // Generate below.
    }
    const ffmpeg = localRequire('ffmpeg-static') as string;
    await execFileAsync(ffmpeg, [
      '-y',
      '-ss',
      '00:00:01',
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=480:-2',
      '-q:v',
      '3',
      outPath,
    ]);
    return toMediaUrl(outPath);
  } catch {
    return null;
  }
}
