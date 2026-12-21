import { ChatAttachment } from '../types';
import { compressCmsImageFile } from './cmsUtils';

export const MAX_CHAT_ATTACHMENTS = 4;
export const MAX_TEXT_FILE_SNIPPET_CHARS = 8000;
export const MAX_UPLOAD_FILE_BYTES = 8 * 1024 * 1024; // 8 MB raw file cap

export interface EmojiCategory {
  id: string;
  label: string;
  emojis: string[];
}

export const MESSENGER_EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  {
    id: 'popular',
    label: 'პოპულარული',
    emojis: ['😊', '😍', '😂', '🥰', '😎', '🙏', '👍', '👏', '❤️', '💖', '🫶', '🤝'],
  },
  {
    id: 'salon',
    label: 'სალონი და განრიგი',
    emojis: ['✨', '💅', '💄', '🌸', '💎', '🎉', '🔥', '✅', '⏰', '📅', '📍', '🚗', '💸'],
  },
];

export function formatFileSizeKa(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isSupportedChatFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.txt') || lower.endsWith('.csv') || lower.endsWith('.pdf')) {
    return true;
  }
  return (
    file.type === 'text/plain' ||
    file.type === 'text/csv' ||
    file.type === 'application/pdf'
  );
}

export function extractDataUrlParts(
  dataUrl: string
): { mimeType: string; base64Data: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec((dataUrl || '').trim());
  if (!match) return null;
  return {
    mimeType: match[1],
    base64Data: match[2],
  };
}

export function insertEmojiAtCursor(
  currentValue: string,
  emoji: string,
  selectionStart: number | null,
  selectionEnd: number | null
): { nextValue: string; nextCursor: number } {
  const start = selectionStart ?? currentValue.length;
  const end = selectionEnd ?? start;
  const safeStart = Math.max(0, Math.min(currentValue.length, start));
  const safeEnd = Math.max(safeStart, Math.min(currentValue.length, end));
  const nextValue = currentValue.slice(0, safeStart) + emoji + currentValue.slice(safeEnd);
  return {
    nextValue,
    nextCursor: safeStart + emoji.length,
  };
}

export async function processChatAttachmentFiles(
  files: FileList | File[],
  existingCount = 0
): Promise<{ attachments: ChatAttachment[]; errors: string[] }> {
  const fileArray = Array.from(files);
  const availableSlots = Math.max(0, MAX_CHAT_ATTACHMENTS - existingCount);
  const attachments: ChatAttachment[] = [];
  const errors: string[] = [];

  if (fileArray.length > availableSlots && availableSlots === 0) {
    errors.push(`მაქსიმუმ ${MAX_CHAT_ATTACHMENTS} ფაილის მიმაგრება შეიძლება.`);
    return { attachments, errors };
  }

  const slice = fileArray.slice(0, availableSlots);
  if (fileArray.length > availableSlots) {
    errors.push(`დაემატა მხოლოდ პირველი ${availableSlots} ფაილი (ლიმიტი ${MAX_CHAT_ATTACHMENTS}).`);
  }

  for (let i = 0; i < slice.length; i += 1) {
    const file = slice[i];
    if (!isSupportedChatFile(file)) {
      errors.push(`ფორმატი არ არის მხარდაჭერილი: ${file.name}`);
      continue;
    }
    if (file.size > MAX_UPLOAD_FILE_BYTES) {
      errors.push(`ფაილი ძალიან დიდია (მაქს. 8MB): ${file.name}`);
      continue;
    }

    const id = `att-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;

    if (file.type.startsWith('image/')) {
      try {
        const compressed = await compressCmsImageFile(file, 880, 0.8);
        attachments.push({
          id,
          name: file.name || `photo-${i + 1}.jpg`,
          mimeType: 'image/jpeg',
          sizeBytes: file.size,
          kind: 'image',
          dataUrl: compressed,
        });
      } catch (err) {
        errors.push(err instanceof Error ? err.message : `ფოტოს დამუშავება ვერ მოხერხდა: ${file.name}`);
      }
      continue;
    }

    const lower = file.name.toLowerCase();
    const isTextLike =
      lower.endsWith('.txt') ||
      lower.endsWith('.csv') ||
      file.type === 'text/plain' ||
      file.type === 'text/csv';

    if (isTextLike) {
      try {
        const rawText = await file.text();
        attachments.push({
          id,
          name: file.name,
          mimeType: file.type || (lower.endsWith('.csv') ? 'text/csv' : 'text/plain'),
          sizeBytes: file.size,
          kind: 'file',
          textContent: rawText.slice(0, MAX_TEXT_FILE_SNIPPET_CHARS),
        });
      } catch {
        errors.push(`ფაილის წაკითხვა ვერ მოხერხდა: ${file.name}`);
      }
      continue;
    }

    // PDF file metadata attachment
    attachments.push({
      id,
      name: file.name,
      mimeType: file.type || 'application/pdf',
      sizeBytes: file.size,
      kind: 'file',
    });
  }

  return { attachments, errors };
}
