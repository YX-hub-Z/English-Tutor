export function toMediaUrl(filePath: string): string {
  return `etmedia://local/?path=${encodeURIComponent(filePath)}`;
}
