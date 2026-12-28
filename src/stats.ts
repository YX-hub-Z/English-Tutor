import { app } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface StudyStats {
  totalSeconds: number;
  daily: Record<string, number>;
  quiz: { answered: number; correct: number };
}

let cache: StudyStats | null = null;

export function resetStatsCache(): void {
  cache = null;
}

function statsFile(): string {
  return path.join(app.getPath('userData'), 'study-stats.json');
}

function todayKey(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

async function readStats(): Promise<StudyStats> {
  if (cache) {
    return cache;
  }
  try {
    const raw = await readFile(statsFile(), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StudyStats>;
    cache = {
      totalSeconds: parsed.totalSeconds ?? 0,
      daily: parsed.daily ?? {},
      quiz: parsed.quiz ?? { answered: 0, correct: 0 },
    };
  } catch {
    cache = { totalSeconds: 0, daily: {}, quiz: { answered: 0, correct: 0 } };
  }
  return cache;
}

async function writeStats(stats: StudyStats): Promise<void> {
  cache = stats;
  await writeFile(statsFile(), JSON.stringify(stats, null, 2), 'utf-8');
}

export async function getStats(): Promise<StudyStats> {
  return readStats();
}

export async function addStudyTime(seconds: number): Promise<StudyStats> {
  const stats = await readStats();
  const safe = Math.max(0, Math.round(seconds));
  stats.totalSeconds += safe;
  const key = todayKey();
  stats.daily[key] = (stats.daily[key] ?? 0) + safe;
  await writeStats(stats);
  return stats;
}

export async function recordQuizAnswer(correct: boolean): Promise<StudyStats> {
  const stats = await readStats();
  stats.quiz.answered += 1;
  if (correct) {
    stats.quiz.correct += 1;
  }
  await writeStats(stats);
  return stats;
}
