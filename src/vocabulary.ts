import { app } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface VocabularyEntry {
  word: string;
  phonetic?: string;
  usPhonetic?: string;
  ukPhonetic?: string;
  chinese?: string;
  levels: string[];
  status: 'learning' | 'mastered';
  addedAt: number;
  lastReviewAt?: number;
  reviewCount: number;
  lookupCount: number;
}

let cache: VocabularyEntry[] | null = null;
let pendingCounts: Record<string, number> | null = null;

export function resetVocabularyCache(): void {
  cache = null;
  pendingCounts = null;
}

function vocabularyFile(): string {
  return path.join(app.getPath('userData'), 'vocabulary.json');
}

function pendingCountsFile(): string {
  return path.join(app.getPath('userData'), 'lookup-counts.json');
}

async function readPendingCounts(): Promise<Record<string, number>> {
  if (pendingCounts) {
    return pendingCounts;
  }
  try {
    const raw = await readFile(pendingCountsFile(), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const result: Record<string, number> = {};
      for (const [key, value] of Object.entries(
        parsed as Record<string, unknown>,
      )) {
        if (typeof value === 'number' && value > 0) {
          result[key.toLowerCase()] = Math.floor(value);
        }
      }
      pendingCounts = result;
    } else {
      pendingCounts = {};
    }
  } catch {
    pendingCounts = {};
  }
  return pendingCounts;
}

async function writePendingCounts(
  counts: Record<string, number>,
): Promise<void> {
  pendingCounts = counts;
  await writeFile(
    pendingCountsFile(),
    JSON.stringify(counts, null, 2),
    'utf-8',
  );
}

async function readVocabulary(): Promise<VocabularyEntry[]> {
  if (cache) {
    return cache;
  }
  try {
    const raw = await readFile(vocabularyFile(), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    cache = Array.isArray(parsed)
      ? (parsed as Partial<VocabularyEntry>[])
          .filter((entry) => typeof entry?.word === 'string' && entry.word)
          .map((entry) => ({
            word: String(entry.word),
            phonetic: entry.phonetic,
            usPhonetic: entry.usPhonetic,
            ukPhonetic: entry.ukPhonetic,
            chinese: entry.chinese,
            levels: Array.isArray(entry.levels)
              ? entry.levels.map((level) => String(level))
              : [],
            status: entry.status === 'mastered' ? 'mastered' : 'learning',
            addedAt: Number(entry.addedAt) || Date.now(),
            lastReviewAt:
              typeof entry.lastReviewAt === 'number'
                ? entry.lastReviewAt
                : undefined,
            reviewCount: Number(entry.reviewCount) || 0,
            lookupCount: Number(entry.lookupCount) || 0,
          }))
      : [];
  } catch {
    cache = [];
  }
  return cache;
}

async function writeVocabulary(entries: VocabularyEntry[]): Promise<void> {
  cache = entries;
  await writeFile(vocabularyFile(), JSON.stringify(entries, null, 2), 'utf-8');
}

export async function listVocabulary(): Promise<VocabularyEntry[]> {
  const entries = await readVocabulary();
  return [...entries].sort((a, b) => b.addedAt - a.addedAt);
}

export async function addVocabulary(entry: {
  word: string;
  phonetic?: string;
  usPhonetic?: string;
  ukPhonetic?: string;
  chinese?: string;
  levels: string[];
}): Promise<VocabularyEntry[]> {
  const entries = await readVocabulary();
  const pending = await readPendingCounts();
  const key = entry.word.toLowerCase();
  const pendingCount = pending[key] ?? 0;
  const existing = entries.find((item) => item.word.toLowerCase() === key);
  if (existing) {
    existing.chinese = entry.chinese ?? existing.chinese;
    existing.phonetic = entry.phonetic ?? existing.phonetic;
    existing.usPhonetic = entry.usPhonetic ?? existing.usPhonetic;
    existing.ukPhonetic = entry.ukPhonetic ?? existing.ukPhonetic;
    if (entry.levels.length > 0) {
      existing.levels = entry.levels;
    }
    if (pendingCount > 0) {
      existing.lookupCount += pendingCount;
      delete pending[key];
      await writePendingCounts(pending);
    }
  } else {
    entries.unshift({
      word: entry.word,
      phonetic: entry.phonetic,
      usPhonetic: entry.usPhonetic,
      ukPhonetic: entry.ukPhonetic,
      chinese: entry.chinese,
      levels: entry.levels,
      status: 'learning',
      addedAt: Date.now(),
      reviewCount: 0,
      lookupCount: pendingCount,
    });
    if (pendingCount > 0) {
      delete pending[key];
      await writePendingCounts(pending);
    }
  }
  await writeVocabulary(entries);
  return listVocabulary();
}

export async function updateVocabularyStatus(
  word: string,
  status: 'learning' | 'mastered',
): Promise<VocabularyEntry[]> {
  const entries = await readVocabulary();
  const entry = entries.find(
    (item) => item.word.toLowerCase() === word.toLowerCase(),
  );
  if (entry) {
    entry.status = status;
  }
  await writeVocabulary(entries);
  return listVocabulary();
}

export async function reviewVocabulary(
  word: string,
  remembered: boolean,
): Promise<VocabularyEntry[]> {
  const entries = await readVocabulary();
  const entry = entries.find(
    (item) => item.word.toLowerCase() === word.toLowerCase(),
  );
  if (entry) {
    entry.reviewCount += 1;
    entry.lastReviewAt = Date.now();
    if (remembered) {
      entry.status = 'mastered';
    }
  }
  await writeVocabulary(entries);
  return listVocabulary();
}

export async function removeVocabulary(
  word: string,
): Promise<VocabularyEntry[]> {
  const key = word.toLowerCase();
  const entries = (await readVocabulary()).filter(
    (item) => item.word.toLowerCase() !== key,
  );
  const pending = await readPendingCounts();
  if (pending[key] !== undefined) {
    delete pending[key];
    await writePendingCounts(pending);
  }
  await writeVocabulary(entries);
  return listVocabulary();
}

export async function getDueReviewCount(): Promise<number> {
  const entries = await readVocabulary();
  return entries.filter((item) => item.status === 'learning').length;
}

export async function recordWordLookup(
  word: string,
): Promise<VocabularyEntry[]> {
  const entries = await readVocabulary();
  const key = word.toLowerCase();
  const entry = entries.find((item) => item.word.toLowerCase() === key);
  if (entry) {
    entry.lookupCount += 1;
    await writeVocabulary(entries);
  } else {
    const pending = await readPendingCounts();
    pending[key] = (pending[key] ?? 0) + 1;
    await writePendingCounts(pending);
  }
  return listVocabulary();
}
