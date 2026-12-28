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

function vocabularyFile(): string {
  return path.join(app.getPath('userData'), 'vocabulary.json');
}

async function readVocabulary(): Promise<VocabularyEntry[]> {
  if (cache) {
    return cache;
  }
  try {
    const raw = await readFile(vocabularyFile(), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    cache = Array.isArray(parsed) ? (parsed as VocabularyEntry[]) : [];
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
  const existing = entries.find(
    (item) => item.word.toLowerCase() === entry.word.toLowerCase(),
  );
  if (existing) {
    existing.chinese = entry.chinese ?? existing.chinese;
    existing.phonetic = entry.phonetic ?? existing.phonetic;
    existing.usPhonetic = entry.usPhonetic ?? existing.usPhonetic;
    existing.ukPhonetic = entry.ukPhonetic ?? existing.ukPhonetic;
    existing.levels = entry.levels;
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
      lookupCount: 0,
    });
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
  const entries = (await readVocabulary()).filter(
    (item) => item.word.toLowerCase() !== word.toLowerCase(),
  );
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
  const entry = entries.find(
    (item) => item.word.toLowerCase() === word.toLowerCase(),
  );
  if (entry) {
    entry.lookupCount += 1;
    await writeVocabulary(entries);
  }
  return listVocabulary();
}
