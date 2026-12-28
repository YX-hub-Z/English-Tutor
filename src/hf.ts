import path from 'node:path';
import { app } from 'electron';
import { env, pipeline, type PipelineType } from '@huggingface/transformers';

const HOSTS = ['https://hf-mirror.com', 'https://huggingface.co'];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setupHfEnv(): void {
  env.cacheDir = path.join(app.getPath('userData'), 'models');
}

export async function loadPipelineWithFallback(
  task: PipelineType,
  model: string,
  options?: Record<string, unknown>,
): Promise<unknown> {
  setupHfEnv();
  let lastError: unknown;
  for (const host of HOSTS) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        env.remoteHost = host;
        return await pipeline(task, model, options);
      } catch (error) {
        lastError = error;
        await delay(1500 * (attempt + 1));
      }
    }
  }
  const detail =
    lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`模型加载失败（可能网络繁忙或被限流）：${detail}`);
}
