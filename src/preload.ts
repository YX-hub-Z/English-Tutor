import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  openVideo: () => ipcRenderer.invoke('dialog:open-video'),
  openSubtitle: () => ipcRenderer.invoke('dialog:open-subtitle'),
  generateSubtitles: (videoPath: string) =>
    ipcRenderer.invoke('asr:generate', videoPath),
  lookupWord: (word: string) => ipcRenderer.invoke('dict:lookup', word),
  listVideos: () => ipcRenderer.invoke('library:list'),
  openVideoByPath: (videoPath: string) =>
    ipcRenderer.invoke('library:open', videoPath),
  removeVideo: (videoPath: string) =>
    ipcRenderer.invoke('library:remove', videoPath),
  getVideoThumbnail: (videoPath: string) =>
    ipcRenderer.invoke('library:thumbnail', videoPath),
  updateVideoProgress: (videoPath: string, position: number) =>
    ipcRenderer.invoke('library:update', videoPath, {
      lastPosition: position,
    }),
  attachSubtitle: (
    videoPath: string,
    subtitlePath: string,
    subtitleName: string,
  ) =>
    ipcRenderer.invoke('library:update', videoPath, {
      subtitlePath,
      subtitleName,
    }),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:maximize-toggle'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  openStandalone: (view: 'wordlist' | 'report') =>
    ipcRenderer.invoke('window:open-standalone', view),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onFullscreenChanged: (callback: (fullscreen: boolean) => void) => {
    const listener = (_event: unknown, fullscreen: boolean) =>
      callback(fullscreen);
    ipcRenderer.on('window:fullscreen-changed', listener);
    return () =>
      ipcRenderer.removeListener('window:fullscreen-changed', listener);
  },
  onMaximizedChanged: (callback: (maximized: boolean) => void) => {
    const listener = (_event: unknown, maximized: boolean) =>
      callback(maximized);
    ipcRenderer.on('window:maximized-changed', listener);
    return () =>
      ipcRenderer.removeListener('window:maximized-changed', listener);
  },
  generateQuestions: (request: {
    apiKey: string;
    baseUrl: string;
    model: string;
    difficulty: string;
    mode: 'quiz' | 'reading';
    avoid?: string[];
    lines: { start: number; text: string }[];
  }) => ipcRenderer.invoke('questions:generate', request),
  saveQuestionSet: (entry: {
    videoPath: string;
    videoName: string;
    mode: 'quiz' | 'reading';
    difficulty: string;
    difficultyHint?: string;
    passage?: string;
    questions: {
      id: number;
      type: string;
      question: string;
      options: string[];
      answer: number;
      explanation: string;
      startTime: number;
      endTime: number;
    }[];
  }) => ipcRenderer.invoke('questions:save', entry),
  listQuestionSets: () => ipcRenderer.invoke('questions:list'),
  deleteQuestionSet: (id: string) => ipcRenderer.invoke('questions:delete', id),
  deleteVideoQuestionSetsBulk: (videoPaths: string[]) =>
    ipcRenderer.invoke('questions:delete-videos', videoPaths),
  toggleQuestionSetFavorite: (id: string) =>
    ipcRenderer.invoke('questions:toggle-favorite', id),
  renameQuestionSet: (id: string, name: string) =>
    ipcRenderer.invoke('questions:rename', id, name),
  recordExam: (
    id: string,
    durationSeconds: number,
    answers: Record<string, string>,
  ) =>
    ipcRenderer.invoke('questions:record-exam', id, durationSeconds, answers),
  recordReview: (
    id: string,
    durationSeconds: number,
    answers: Record<string, string>,
  ) =>
    ipcRenderer.invoke('questions:record-review', id, durationSeconds, answers),
  listVocab: () => ipcRenderer.invoke('vocab:list'),
  addVocab: (entry: {
    word: string;
    phonetic?: string;
    usPhonetic?: string;
    ukPhonetic?: string;
    chinese?: string;
    levels: string[];
  }) => ipcRenderer.invoke('vocab:add', entry),
  updateVocabStatus: (word: string, status: 'learning' | 'mastered') =>
    ipcRenderer.invoke('vocab:update-status', word, status),
  reviewVocab: (word: string, remembered: boolean) =>
    ipcRenderer.invoke('vocab:review', word, remembered),
  removeVocab: (word: string) => ipcRenderer.invoke('vocab:remove', word),
  getDueReview: () => ipcRenderer.invoke('vocab:due'),
  recordWordLookup: (word: string) =>
    ipcRenderer.invoke('vocab:record-lookup', word),
  getStudyStats: () => ipcRenderer.invoke('stats:get'),
  addStudyTime: (seconds: number) =>
    ipcRenderer.invoke('stats:add-time', seconds),
  recordQuizAnswer: (correct: boolean) =>
    ipcRenderer.invoke('stats:record-quiz', correct),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch: {
    videoFolder?: string;
    subtitleFolder?: string;
    subtitleOutputFolder?: string;
    askDefaultFolder?: boolean;
    passColor?: string;
  }) => ipcRenderer.invoke('settings:set', patch),
  pickFolder: () => ipcRenderer.invoke('settings:pick-folder'),
  getDataSizes: () => ipcRenderer.invoke('data:sizes'),
  clearData: (
    kind: 'library' | 'vocabulary' | 'questions' | 'stats' | 'tests',
  ) => ipcRenderer.invoke('data:clear', kind),
  setDataPath: (targetDir: string) =>
    ipcRenderer.invoke('storage:set-data-path', targetDir),
  listTests: () => ipcRenderer.invoke('tests:list'),
  saveTest: (record: {
    mode: 'zh2en' | 'en2zh';
    dateStart: string;
    dateEnd: string;
    plannedCount: number;
    completedCount: number;
    correctCount: number;
    accuracy: number;
    status: 'completed' | 'unfinished';
    wrongWords: { word: string; userAnswer: string; correctAnswer: string }[];
    items: {
      word: string;
      prompt: string;
      userAnswer: string;
      correctAnswer: string;
      isCorrect: boolean | null;
    }[];
    selfChecks?: Record<string, boolean>;
  }) => ipcRenderer.invoke('tests:save', record),
  updateTestSelfChecks: (id: string, checks: Record<string, boolean>) =>
    ipcRenderer.invoke('tests:update-self-checks', id, checks),
  deleteTests: (ids: string[]) => ipcRenderer.invoke('tests:delete', ids),
  getPausedTest: () => ipcRenderer.invoke('tests:paused-get'),
  savePausedTest: (test: {
    mode: 'zh2en' | 'en2zh';
    dateStart: string;
    dateEnd: string;
    plannedCount: number;
    words: string[];
    currentIndex: number;
    answers: { word: string; userAnswer: string }[];
    input?: string;
    startedAt: number;
  }) => ipcRenderer.invoke('tests:paused-save', test),
  clearPausedTest: () => ipcRenderer.invoke('tests:paused-clear'),
  translateCues: (texts: string[]) =>
    ipcRenderer.invoke('translate:cues', texts),
  onAsrProgress: (callback: (message: string) => void) => {
    const listener = (_event: unknown, message: string) => callback(message);
    ipcRenderer.on('asr:progress', listener);
    return () => ipcRenderer.removeListener('asr:progress', listener);
  },
  onTranslateProgress: (
    callback: (progress: { done: number; total: number }) => void,
  ) => {
    const listener = (
      _event: unknown,
      progress: { done: number; total: number },
    ) => callback(progress);
    ipcRenderer.on('translate:progress', listener);
    return () => ipcRenderer.removeListener('translate:progress', listener);
  },
});
