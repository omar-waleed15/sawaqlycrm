import { contentsApi, socialApi } from '@/lib/api';

const MB = 1024 * 1024;
/** The CRM storage upload accepts files up to this size. */
export const STORAGE_UPLOAD_LIMIT = 50 * MB;
/** Larger files go through Outstand's media upload, which accepts up to this size. */
export const OUTSTAND_UPLOAD_LIMIT = 100 * MB;

/**
 * Uploads post media and returns public URLs in the same order as `files`.
 * Files up to 50 MB go to CRM storage in one request; larger ones (up to 100 MB)
 * go through Outstand one at a time. Both give URLs Outstand can publish from.
 */
export async function uploadContentMedia(files: File[], onProgress?: (percent: number) => void): Promise<string[]> {
  const tooBig = files.find((f) => f.size > OUTSTAND_UPLOAD_LIMIT);
  if (tooBig) {
    throw new Error(`${tooBig.name} is larger than 100 MB. Compress it and try again.`);
  }

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0) || 1;
  let doneBytes = 0;
  const report = (batchBytes: number, pct: number) =>
    onProgress?.(Math.min(100, Math.round(((doneBytes + (batchBytes * pct) / 100) / totalBytes) * 100)));

  const urls: string[] = new Array(files.length);
  const smallIdx = files.map((f, i) => (f.size <= STORAGE_UPLOAD_LIMIT ? i : -1)).filter((i) => i >= 0);

  if (smallIdx.length > 0) {
    const batchBytes = smallIdx.reduce((sum, i) => sum + files[i].size, 0);
    const form = new FormData();
    smallIdx.forEach((i) => form.append('files', files[i]));
    const res = await contentsApi.upload(form, (pct) => report(batchBytes, pct));
    smallIdx.forEach((fileIdx, n) => {
      urls[fileIdx] = res.public_urls[n];
    });
    doneBytes += batchBytes;
  }

  for (let i = 0; i < files.length; i++) {
    if (files[i].size <= STORAGE_UPLOAD_LIMIT) continue;
    const uploaded = await socialApi.uploadMediaToOutstand(files[i], (pct) => report(files[i].size, pct));
    if (!uploaded?.url) throw new Error(`Upload failed for ${files[i].name}`);
    urls[i] = uploaded.url;
    doneBytes += files[i].size;
  }

  return urls;
}

/**
 * The CRM `platform` value (e.g. "facebook,instagram") for the accounts a post targets,
 * or '' when none are picked. Both TikTok networks count as "tiktok".
 */
export function platformsForAccounts(
  accounts: { outstand_account_id?: string | null; platform: string }[],
  targetIds: string[]
): string {
  const platforms = accounts
    .filter((a) => a.outstand_account_id && targetIds.includes(a.outstand_account_id))
    .map((a) => (a.platform.startsWith('tiktok') ? 'tiktok' : a.platform));
  return Array.from(new Set(platforms)).join(',');
}
