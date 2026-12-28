import { app, BrowserWindow, dialog, ipcMain, Menu, protocol } from 'electron';
import type { OpenDialogOptions } from 'electron';
import path from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import started from 'electron-squirrel-startup';
import { transcribeVideo } from './asr';
import { lookupWord } from './dictionary';
import { cuesToSrt } from './subtitles';
import { translateTexts } from './translate';
import {
  addToLibrary,
  getVideoThumbnail,
  listLibrary,
  removeFromLibrary,
  resetLibraryCache,
  updateLibraryEntry,
} from './library';
import { toMediaUrl } from './media-url';
import { generateQuestions } from './questions';
import type { QuestionRequest } from './questions';
import {
  deleteQuestionSet,
  deleteQuestionSetsForVideos,
  listQuestionSets,
  recordExam,
  recordReview,
  renameQuestionSet,
  resetQuestionStoreCache,
  saveQuestionSet,
  toggleQuestionSetFavorite,
} from './question-store';
import {
  addVocabulary,
  getDueReviewCount,
  listVocabulary,
  recordWordLookup,
  removeVocabulary,
  resetVocabularyCache,
  reviewVocabulary,
  updateVocabularyStatus,
} from './vocabulary';
import {
  addStudyTime,
  getStats,
  recordQuizAnswer,
  resetStatsCache,
} from './stats';
import { getSettings, resetSettingsCache, updateSettings } from './settings';
import {
  clearPausedTest,
  deleteTests,
  getPausedTest,
  listTests,
  resetTestsCache,
  savePausedTest,
  saveTest,
  updateTestSelfChecks,
} from './tests';
import type { PausedTest, TestRecord } from './tests';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;

const DEFAULT_USER_DATA = app.getPath('userData');
const STORAGE_POINTER_FILE = path.join(
  DEFAULT_USER_DATA,
  'storage-location.json',
);

function applyStoredDataPath(): void {
  try {
    if (!existsSync(STORAGE_POINTER_FILE)) {
      return;
    }
    const parsed = JSON.parse(readFileSync(STORAGE_POINTER_FILE, 'utf-8')) as {
      dataDir?: unknown;
    };
    if (typeof parsed.dataDir !== 'string' || !parsed.dataDir.trim()) {
      return;
    }
    const target = path.resolve(parsed.dataDir);
    if (!existsSync(target)) {
      return;
    }
    app.setPath('userData', target);
  } catch {
    // Keep the default data directory when the pointer is invalid.
  }
}
applyStoredDataPath();

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'etmedia',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

const projectRoot = path.join(__dirname, '..', '..');
const appIcon = existsSync(path.join(projectRoot, 'icon.ico'))
  ? path.join(projectRoot, 'icon.ico')
  : path.join(projectRoot, 'icon.png');

const createWindow = () => {
  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'English Tutor',
    frame: false,
    thickFrame: true,
    resizable: true,
    icon: appIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      webSecurity: true,
    },
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreen-changed', true);
  });
  mainWindow.on('leave-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreen-changed', false);
  });
  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', false);
  });
};

const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mkv', 'mov', 'avi', 'm4v'];

ipcMain.handle('dialog:open-video', async () => {
  const settings = await getSettings();
  const options: OpenDialogOptions = {
    title: '选择英语视频',
    properties: ['openFile'],
    filters: [{ name: '视频文件', extensions: VIDEO_EXTENSIONS }],
    defaultPath: settings.videoFolder || undefined,
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  const filePath = result.filePaths[0];
  void addToLibrary({
    path: filePath,
    name: path.basename(filePath),
    lastOpenedAt: Date.now(),
  });
  return {
    path: filePath,
    name: path.basename(filePath),
    url: toMediaUrl(filePath),
    folder: path.dirname(filePath),
  };
});

ipcMain.handle('dialog:open-subtitle', async () => {
  const settings = await getSettings();
  const options: OpenDialogOptions = {
    title: '选择字幕文件',
    properties: ['openFile'],
    filters: [{ name: '字幕文件', extensions: ['srt', 'vtt'] }],
    defaultPath: settings.subtitleFolder || undefined,
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  const filePath = result.filePaths[0];
  try {
    const content = await readFile(filePath, 'utf-8');
    return {
      path: filePath,
      name: path.basename(filePath),
      content: content.replace(/^\uFEFF/, ''),
      folder: path.dirname(filePath),
    };
  } catch (error) {
    throw new Error(
      `无法读取字幕文件：${error instanceof Error ? error.message : String(error)}`,
    );
  }
});

ipcMain.handle('asr:generate', async (_event, videoPath: string) => {
  if (typeof videoPath !== 'string' || !videoPath) {
    throw new Error('无效的视频路径');
  }
  const cues = await transcribeVideo(videoPath, (message) => {
    mainWindow?.webContents.send('asr:progress', message);
  });
  const baseName = path.basename(videoPath, path.extname(videoPath));
  const settings = await getSettings();
  const subtitlesDir = path.join(
    settings.subtitleOutputFolder ||
      path.join(app.getPath('desktop'), 'English Tutor Subtitles'),
  );
  await mkdir(subtitlesDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const srtName = `${baseName}-${stamp}.srt`;
  const srtPath = path.join(subtitlesDir, srtName);
  await writeFile(srtPath, cuesToSrt(cues), 'utf-8');
  return {
    name: `${baseName}（自动生成）`,
    cues,
    srtPath,
  };
});

ipcMain.handle('dict:lookup', async (_event, word: string) => {
  if (typeof word !== 'string' || !word.trim()) {
    return null;
  }
  return lookupWord(word.trim());
});

ipcMain.handle('library:list', async () => {
  return listLibrary();
});

ipcMain.handle('library:open', async (_event, videoPath: string) => {
  if (typeof videoPath !== 'string' || !videoPath) {
    throw new Error('无效的视频路径');
  }
  try {
    const info = await stat(videoPath);
    if (!info.isFile()) {
      throw new Error('文件不存在');
    }
  } catch {
    throw new Error('视频文件不存在或已被移动');
  }
  const entries = await addToLibrary({
    path: videoPath,
    name: path.basename(videoPath),
    lastOpenedAt: Date.now(),
  });
  const entry = entries.find((item) => item.path === videoPath);
  let subtitle: { path: string; name: string; content: string } | null = null;
  if (entry?.subtitlePath) {
    try {
      const content = await readFile(entry.subtitlePath, 'utf-8');
      subtitle = {
        path: entry.subtitlePath,
        name: entry.subtitleName ?? path.basename(entry.subtitlePath),
        content: content.replace(/^\uFEFF/, ''),
      };
    } catch {
      subtitle = null;
    }
  }
  return {
    path: videoPath,
    name: path.basename(videoPath),
    url: toMediaUrl(videoPath),
    lastPosition: entry?.lastPosition ?? 0,
    subtitle,
  };
});

ipcMain.handle('library:remove', async (_event, videoPath: string) => {
  if (typeof videoPath !== 'string' || !videoPath) {
    throw new Error('无效的视频路径');
  }
  return removeFromLibrary(videoPath);
});

ipcMain.handle('library:thumbnail', async (_event, videoPath: string) => {
  if (typeof videoPath !== 'string' || !videoPath) {
    return null;
  }
  return getVideoThumbnail(videoPath);
});

ipcMain.handle(
  'library:update',
  async (
    _event,
    videoPath: string,
    patch: {
      lastPosition?: number;
      subtitlePath?: string;
      subtitleName?: string;
    },
  ) => {
    if (typeof videoPath !== 'string' || !videoPath) {
      throw new Error('无效的视频路径');
    }
    return updateLibraryEntry(videoPath, patch);
  },
);

ipcMain.handle('window:toggle-fullscreen', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
  if (!win) {
    return false;
  }
  const next = !win.isFullScreen();
  win.setFullScreen(next);
  return next;
});

ipcMain.handle('window:minimize', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
  win?.minimize();
  return true;
});

ipcMain.handle('window:maximize-toggle', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
  if (!win) {
    return false;
  }
  if (win.isMaximized()) {
    win.unmaximize();
  } else {
    win.maximize();
  }
  return win.isMaximized();
});

ipcMain.handle('window:close', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
  win?.close();
  return true;
});

ipcMain.handle('window:is-maximized', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
  return win?.isMaximized() ?? false;
});

ipcMain.handle('window:open-standalone', async (_event, view: string) => {
  const win = new BrowserWindow({
    width: 960,
    height: 720,
    minWidth: 480,
    minHeight: 320,
    title: 'English Tutor',
    frame: false,
    thickFrame: true,
    resizable: true,
    icon: appIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      webSecurity: true,
    },
  });
  win.on('enter-full-screen', () =>
    win.webContents.send('window:fullscreen-changed', true),
  );
  win.on('leave-full-screen', () =>
    win.webContents.send('window:fullscreen-changed', false),
  );
  win.on('maximize', () =>
    win.webContents.send('window:maximized-changed', true),
  );
  win.on('unmaximize', () =>
    win.webContents.send('window:maximized-changed', false),
  );
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    await win.loadURL(`${MAIN_WINDOW_VITE_DEV_SERVER_URL}?view=${view}`);
  } else {
    await win.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
      { query: { view } },
    );
  }
  return true;
});

ipcMain.handle(
  'questions:generate',
  async (_event, request: QuestionRequest) => {
    if (
      !request ||
      typeof request.apiKey !== 'string' ||
      !request.apiKey.trim()
    ) {
      throw new Error('请先在 AI 设置中填写 API Key');
    }
    if (!Array.isArray(request.lines) || request.lines.length === 0) {
      throw new Error('没有可用的字幕内容，无法出题');
    }
    return generateQuestions(request);
  },
);

ipcMain.handle(
  'questions:save',
  async (
    _event,
    entry: {
      videoPath: string;
      videoName: string;
      mode: 'quiz' | 'reading';
      difficulty: string;
      difficultyHint?: string;
      passage?: string;
      questions: unknown[];
    },
  ) => {
    if (
      !entry ||
      typeof entry.videoPath !== 'string' ||
      !Array.isArray(entry.questions)
    ) {
      throw new Error('无效的题目数据');
    }
    return saveQuestionSet(entry as Parameters<typeof saveQuestionSet>[0]);
  },
);

ipcMain.handle('questions:list', async () => {
  return listQuestionSets();
});

ipcMain.handle('questions:delete', async (_event, id: string) => {
  if (typeof id !== 'string' || !id) {
    throw new Error('无效的题目数据');
  }
  return deleteQuestionSet(id);
});

ipcMain.handle(
  'questions:delete-videos',
  async (_event, videoPaths: string[]) => {
    if (!Array.isArray(videoPaths)) {
      throw new Error('无效的视频路径');
    }
    return deleteQuestionSetsForVideos(videoPaths);
  },
);

ipcMain.handle('questions:toggle-favorite', async (_event, id: string) => {
  return toggleQuestionSetFavorite(id);
});

ipcMain.handle('questions:rename', async (_event, id: string, name: string) => {
  return renameQuestionSet(id, name);
});

ipcMain.handle(
  'questions:record-exam',
  async (
    _event,
    id: string,
    durationSeconds: number,
    answers: Record<string, string>,
  ) => {
    return recordExam(id, durationSeconds, answers);
  },
);

ipcMain.handle(
  'questions:record-review',
  async (
    _event,
    id: string,
    durationSeconds: number,
    answers: Record<string, string>,
  ) => {
    return recordReview(id, durationSeconds, answers);
  },
);

ipcMain.handle('vocab:list', async () => {
  return listVocabulary();
});

ipcMain.handle(
  'vocab:add',
  async (
    _event,
    entry: {
      word: string;
      phonetic?: string;
      chinese?: string;
      levels: string[];
    },
  ) => {
    if (!entry || typeof entry.word !== 'string' || !entry.word.trim()) {
      throw new Error('无效的单词');
    }
    return addVocabulary({
      word: entry.word.trim(),
      phonetic: entry.phonetic,
      chinese: entry.chinese,
      levels: Array.isArray(entry.levels) ? entry.levels : [],
    });
  },
);

ipcMain.handle(
  'vocab:update-status',
  async (_event, word: string, status: 'learning' | 'mastered') => {
    return updateVocabularyStatus(word, status);
  },
);

ipcMain.handle(
  'vocab:review',
  async (_event, word: string, remembered: boolean) => {
    return reviewVocabulary(word, remembered);
  },
);

ipcMain.handle('vocab:remove', async (_event, word: string) => {
  return removeVocabulary(word);
});

ipcMain.handle('vocab:due', async () => {
  return getDueReviewCount();
});

ipcMain.handle('vocab:record-lookup', async (_event, word: string) => {
  if (typeof word !== 'string' || !word.trim()) {
    return listVocabulary();
  }
  return recordWordLookup(word.trim());
});

ipcMain.handle('stats:get', async () => {
  return getStats();
});

ipcMain.handle('stats:add-time', async (_event, seconds: number) => {
  return addStudyTime(seconds);
});

ipcMain.handle('stats:record-quiz', async (_event, correct: boolean) => {
  return recordQuizAnswer(correct);
});

ipcMain.handle('settings:get', async () => {
  return getSettings();
});

ipcMain.handle(
  'settings:set',
  async (_event, patch: Record<string, unknown>) => {
    return updateSettings(patch as Parameters<typeof updateSettings>[0]);
  },
);

ipcMain.handle('settings:pick-folder', async () => {
  const options: OpenDialogOptions = {
    title: '选择文件夹',
    properties: ['openDirectory', 'createDirectory'],
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

async function dirSize(dir: string): Promise<number> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    let total = 0;
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        total += await dirSize(full);
      } else {
        try {
          total += (await stat(full)).size;
        } catch {
          // Ignore.
        }
      }
    }
    return total;
  } catch {
    return 0;
  }
}

async function cleanJunkFiles(): Promise<number> {
  let removed = 0;
  const targets = [
    path.join(app.getPath('userData'), 'thumbnails'),
    path.join(process.env.LOCALAPPDATA ?? tmpdir(), 'EnglishTutor'),
  ];
  for (const target of targets) {
    try {
      await rm(target, { recursive: true, force: true });
      removed += 1;
    } catch {
      // Ignore.
    }
  }
  try {
    const entries = await readdir(tmpdir());
    for (const entry of entries) {
      if (entry.startsWith('english-tutor-')) {
        await rm(path.join(tmpdir(), entry), {
          recursive: true,
          force: true,
        });
        removed += 1;
      }
    }
  } catch {
    // Ignore.
  }
  return removed;
}

ipcMain.handle('data:sizes', async () => {
  const userData = app.getPath('userData');
  const sizeOf = async (file: string) => {
    try {
      return (await stat(file)).size;
    } catch {
      return 0;
    }
  };
  const cache =
    (await dirSize(path.join(userData, 'thumbnails'))) +
    (await dirSize(
      path.join(process.env.LOCALAPPDATA ?? tmpdir(), 'EnglishTutor'),
    ));
  return {
    library: await sizeOf(path.join(userData, 'video-library.json')),
    vocabulary:
      (await sizeOf(path.join(userData, 'vocabulary.json'))) +
      (await sizeOf(path.join(userData, 'lookup-counts.json'))),
    questions: await sizeOf(path.join(userData, 'question-sets.json')),
    stats: await sizeOf(path.join(userData, 'study-stats.json')),
    tests:
      (await sizeOf(path.join(userData, 'test-records.json'))) +
      (await sizeOf(path.join(userData, 'paused-test.json'))),
    cache,
  };
});

ipcMain.handle('data:clear', async (_event, kind: string) => {
  const userData = app.getPath('userData');
  if (kind === 'library') {
    await writeFile(path.join(userData, 'video-library.json'), '[]', 'utf-8');
    resetLibraryCache();
  } else if (kind === 'vocabulary') {
    await writeFile(path.join(userData, 'vocabulary.json'), '[]', 'utf-8');
    await writeFile(path.join(userData, 'lookup-counts.json'), '{}', 'utf-8');
    resetVocabularyCache();
  } else if (kind === 'questions') {
    await writeFile(path.join(userData, 'question-sets.json'), '[]', 'utf-8');
    resetQuestionStoreCache();
  } else if (kind === 'stats') {
    await writeFile(
      path.join(userData, 'study-stats.json'),
      '{"totalSeconds":0,"daily":{},"quiz":{"answered":0,"correct":0}}',
      'utf-8',
    );
    resetStatsCache();
  } else if (kind === 'tests') {
    await writeFile(path.join(userData, 'test-records.json'), '[]', 'utf-8');
    await writeFile(path.join(userData, 'paused-test.json'), 'null', 'utf-8');
    resetTestsCache();
  } else {
    throw new Error('未知的数据类型');
  }
  return { ok: true };
});

ipcMain.handle('storage:set-data-path', async (_event, targetDir: string) => {
  if (typeof targetDir !== 'string' || !targetDir.trim()) {
    throw new Error('无效的目录');
  }
  const currentDir = path.resolve(app.getPath('userData'));
  const nextDir = path.resolve(targetDir.trim());
  if (currentDir.toLowerCase() === nextDir.toLowerCase()) {
    return { dataPath: currentDir };
  }
  const currentPrefix = `${currentDir.toLowerCase()}${path.sep}`;
  const nextPrefix = `${nextDir.toLowerCase()}${path.sep}`;
  if (
    currentPrefix.startsWith(nextPrefix) ||
    nextPrefix.startsWith(currentPrefix)
  ) {
    throw new Error('不能选择当前数据目录的子目录或上级目录');
  }
  await mkdir(nextDir, { recursive: true });
  const files = [
    'video-library.json',
    'vocabulary.json',
    'lookup-counts.json',
    'question-sets.json',
    'study-stats.json',
    'app-settings.json',
    'test-records.json',
    'paused-test.json',
  ];
  for (const file of files) {
    const source = path.join(currentDir, file);
    if (!existsSync(source)) {
      continue;
    }
    try {
      await cp(source, path.join(nextDir, file), { force: true });
    } catch {
      // Ignore individual copy errors and keep the app usable.
    }
  }
  const modelsSource = path.join(currentDir, 'models');
  if (existsSync(modelsSource)) {
    try {
      await cp(modelsSource, path.join(nextDir, 'models'), {
        recursive: true,
        force: true,
      });
    } catch {
      // Models can be downloaded again if copying fails.
    }
  }
  app.setPath('userData', nextDir);
  writeFileSync(
    STORAGE_POINTER_FILE,
    JSON.stringify({ dataDir: nextDir }, null, 2),
    'utf-8',
  );
  resetLibraryCache();
  resetVocabularyCache();
  resetQuestionStoreCache();
  resetStatsCache();
  resetSettingsCache();
  resetTestsCache();
  return { dataPath: app.getPath('userData') };
});

ipcMain.handle('tests:list', async () => {
  return listTests();
});

ipcMain.handle('tests:save', async (_event, record: TestRecord) => {
  return saveTest(record);
});

ipcMain.handle(
  'tests:update-self-checks',
  async (_event, id: string, checks: Record<string, boolean>) => {
    if (
      typeof id !== 'string' ||
      !id ||
      !checks ||
      typeof checks !== 'object'
    ) {
      throw new Error('无效的自查数据');
    }
    return updateTestSelfChecks(id, checks);
  },
);

ipcMain.handle('tests:delete', async (_event, ids: string[]) => {
  if (!Array.isArray(ids)) {
    throw new Error('无效的参数');
  }
  return deleteTests(ids);
});

ipcMain.handle('tests:paused-get', async () => {
  return getPausedTest();
});

ipcMain.handle('tests:paused-save', async (_event, test: PausedTest) => {
  await savePausedTest(test);
  return { ok: true };
});

ipcMain.handle('tests:paused-clear', async () => {
  await clearPausedTest();
  return { ok: true };
});

ipcMain.handle('translate:cues', async (_event, texts: string[]) => {
  if (!Array.isArray(texts) || texts.some((item) => typeof item !== 'string')) {
    throw new Error('无效的翻译参数');
  }
  return translateTexts(texts, (done, total) => {
    mainWindow?.webContents.send('translate:progress', { done, total });
  });
});

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.registerFileProtocol('etmedia', (request, callback) => {
    try {
      const url = new URL(request.url);
      const filePath = url.searchParams.get('path');
      if (!filePath) {
        callback({ error: -6 });
        return;
      }
      callback({ path: filePath });
    } catch {
      callback({ error: -2 });
    }
  });
  createWindow();

  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    void cleanJunkFiles().finally(() => app.quit());
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
