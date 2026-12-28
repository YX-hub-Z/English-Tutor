export interface SubtitleCue {
  id: number;
  start: number;
  end: number;
  text: string;
  zh?: string;
}

export function parseTimestamp(raw: string): number {
  const match = raw.trim().match(/(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/);
  if (!match) {
    return Number.NaN;
  }
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4].padEnd(3, '0'));
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

export function parseSubtitles(content: string): SubtitleCue[] {
  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!normalized) {
    return [];
  }

  const isVtt = /^WEBVTT\b/i.test(normalized);
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  let id = 1;

  for (const block of blocks) {
    const lines = block.split('\n').map((line) => line.trim());
    if (lines.length === 0) {
      continue;
    }

    const first = lines[0];
    if (
      isVtt &&
      (first.toUpperCase() === 'WEBVTT' || first.startsWith('NOTE'))
    ) {
      continue;
    }

    let timestampIndex = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].includes('-->')) {
        timestampIndex = i;
        break;
      }
    }
    if (timestampIndex === -1) {
      continue;
    }

    const [startRaw, endRaw = ''] = lines[timestampIndex]
      .split('-->')
      .map((part) => part.trim());
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw.split(/\s+/)[0]);
    if (Number.isNaN(start) || Number.isNaN(end)) {
      continue;
    }

    const text = lines
      .slice(timestampIndex + 1)
      .join(' ')
      .trim();
    if (!text) {
      continue;
    }

    cues.push({ id: id++, start, end, text });
  }

  return cues;
}

function formatTimestamp(seconds: number): string {
  const totalMs = Math.round(seconds * 1000);
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(
    s,
  ).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function cuesToSrt(cues: SubtitleCue[]): string {
  return cues
    .map((cue, index) => {
      const end = Number.isFinite(cue.end) ? cue.end : cue.start + 5;
      return `${index + 1}\n${formatTimestamp(cue.start)} --> ${formatTimestamp(
        end,
      )}\n${cue.text}\n`;
    })
    .join('\n');
}
