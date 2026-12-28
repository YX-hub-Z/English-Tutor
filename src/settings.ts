import { app } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface AppSettings {
  videoFolder: string;
  subtitleFolder: string;
  subtitleOutputFolder: string;
  askDefaultFolder: boolean;
  passColor: string;
}

const defaults: AppSettings = {
  videoFolder: '',
  subtitleFolder: '',
  subtitleOutputFolder: '',
  askDefaultFolder: true,
  passColor: '#2563eb',
};

let cache: AppSettings | null = null;

export function resetSettingsCache(): void {
  cache = null;
}

function settingsFile(): string {
  return path.join(app.getPath('userData'), 'app-settings.json');
}

async function readSettings(): Promise<AppSettings> {
  if (cache) {
    return cache;
  }
  try {
    const raw = await readFile(settingsFile(), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    cache = { ...defaults, ...parsed };
  } catch {
    cache = { ...defaults };
  }
  return cache;
}

export async function getSettings(): Promise<
  AppSettings & { dataPath: string }
> {
  const settings = await readSettings();
  return { ...settings, dataPath: app.getPath('userData') };
}

export async function updateSettings(
  patch: Partial<AppSettings>,
): Promise<AppSettings & { dataPath: string }> {
  const settings = { ...(await readSettings()), ...patch };
  cache = settings;
  await writeFile(settingsFile(), JSON.stringify(settings, null, 2), 'utf-8');
  return { ...settings, dataPath: app.getPath('userData') };
}
