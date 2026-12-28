import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import type { SubtitleCue } from './subtitles';
import { loadPipelineWithFallback } from './hf';

const execFileAsync = promisify(execFile);

type ProgressCallback = (message: string) => void;

interface WhisperChunk {
  timestamp: [number, number];
  text: string;
}

interface WhisperOutput {
  text: string;
  chunks?: WhisperChunk[];
}

type WhisperPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<WhisperOutput>;

let transcriberPromise: Promise<WhisperPipeline> | null = null;

function getTranscriber(): Promise<WhisperPipeline> {
  if (!transcriberPromise) {
    transcriberPromise = (async () => {
      return loadPipelineWithFallback(
        'automatic-speech-recognition',
        'Xenova/whisper-base',
        { dtype: 'fp32' },
      ) as Promise<WhisperPipeline>;
    })().catch((error) => {
      transcriberPromise = null;
      throw error;
    });
  }
  return transcriberPromise;
}

async function extractAudio(videoPath: string, wavPath: string): Promise<void> {
  await execFileAsync(ffmpegPath!, [
    '-y',
    '-i',
    videoPath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-f',
    'wav',
    wavPath,
  ]);
}

function decodeWav(buffer: Buffer): Float32Array {
  const view = new DataView(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  let offset = 12;
  let channels = 1;
  let bitsPerSample = 16;
  let dataChunk: Buffer | null = null;

  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === 'fmt ') {
      const audioFormat = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      bitsPerSample = view.getUint16(body + 14, true);
      if (audioFormat !== 1) {
        throw new Error('不支持的音频格式');
      }
    } else if (id === 'data') {
      dataChunk = buffer.subarray(body, body + size);
      break;
    }
    offset = body + size + (size % 2);
  }

  if (!dataChunk) {
    throw new Error('音频中没有找到数据');
  }
  if (bitsPerSample !== 16) {
    throw new Error('仅支持 16 位音频');
  }

  const frameCount = Math.floor(dataChunk.length / (channels * 2));
  const samples = new Float32Array(frameCount);
  const dataView = new DataView(
    dataChunk.buffer,
    dataChunk.byteOffset,
    dataChunk.byteLength,
  );
  for (let i = 0; i < frameCount; i += 1) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel += 1) {
      sum += dataView.getInt16((i * channels + channel) * 2, true);
    }
    samples[i] = sum / channels / 32768;
  }
  return samples;
}

export async function transcribeVideo(
  videoPath: string,
  onProgress: ProgressCallback,
): Promise<SubtitleCue[]> {
  const tempDir = await mkdtemp(path.join(tmpdir(), 'english-tutor-'));
  const wavPath = path.join(tempDir, 'audio.wav');

  try {
    onProgress('正在从视频中提取声音…');
    await extractAudio(videoPath, wavPath);

    onProgress('正在加载语音识别模型（首次使用需下载，之后可离线）…');
    const transcriber = await getTranscriber();

    onProgress('正在识别并生成字幕，你可以继续观看视频…');
    const samples = decodeWav(await readFile(wavPath));
    const output = await transcriber(samples, {
      return_timestamps: true,
      chunk_length_s: 30,
      stride_length_s: 5,
    });

    const cues: SubtitleCue[] = [];
    let id = 1;
    for (const chunk of output.chunks ?? []) {
      const text = chunk.text.trim();
      const [start, end] = chunk.timestamp;
      if (!text || !Number.isFinite(start) || !Number.isFinite(end)) {
        continue;
      }
      cues.push({ id: id++, start, end, text });
    }

    if (cues.length === 0 && output.text.trim()) {
      cues.push({
        id: 1,
        start: 0,
        end: Number.POSITIVE_INFINITY,
        text: output.text.trim(),
      });
    }

    return cues;
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
