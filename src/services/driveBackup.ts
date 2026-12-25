import {
  DRIVE_BACKUP_FILENAME,
  EkoNailsBackupPayload,
  validateBackupPayload,
} from '../utils/backupUtils';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

interface DriveFileEntry {
  id: string;
  name: string;
  modifiedTime?: string;
}

async function findExistingDriveBackupFile(accessToken: string): Promise<DriveFileEntry | null> {
  const q = encodeURIComponent(
    `name = '${DRIVE_BACKUP_FILENAME}' and trashed = false`
  );
  const url = `${DRIVE_FILES_API}?spaces=appDataFolder&q=${q}&orderBy=modifiedTime%20desc&pageSize=1&fields=files(id,name,modifiedTime)`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('DRIVE_AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Google Drive ძებნა ვერ შესრულდა (${res.status})`);
  }

  const data = (await res.json()) as { files?: DriveFileEntry[] };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

/**
 * Uploads (creates or updates) `ekonails-backup.json` directly in the signed-in user's Google Drive appDataFolder.
 */
export async function uploadBackupToGoogleDrive(
  accessToken: string,
  payload: EkoNailsBackupPayload
): Promise<{ fileId: string; modifiedTime: string }> {
  const existing = await findExistingDriveBackupFile(accessToken);

  const boundary = 'ekonails_drive_backup_boundary_v1';
  const metadata = existing
    ? { name: DRIVE_BACKUP_FILENAME, mimeType: 'application/json' }
    : {
        name: DRIVE_BACKUP_FILENAME,
        mimeType: 'application/json',
        parents: ['appDataFolder'],
        description: 'ეკოNail — სრული სარეზერვო ასლი (პარამეტრები, სერვისები, მომხმარებლები, ჩანაწერები)',
      };

  const jsonBody = JSON.stringify(payload, null, 2);
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${jsonBody}\r\n` +
    `--${boundary}--`;

  const endpoint = existing
    ? `${DRIVE_UPLOAD_API}/${encodeURIComponent(existing.id)}?uploadType=multipart&fields=id,modifiedTime`
    : `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,modifiedTime`;

  const res = await fetch(endpoint, {
    method: existing ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('DRIVE_AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Google Drive ატვირთვა ვერ შესრულდა (${res.status})`);
  }

  const saved = (await res.json()) as { id: string; modifiedTime?: string };
  return {
    fileId: saved.id,
    modifiedTime: saved.modifiedTime || payload.exportedAt,
  };
}

/**
 * Downloads and validates the latest `ekonails-backup.json` from the user's Google Drive.
 */
export async function downloadLatestBackupFromGoogleDrive(
  accessToken: string,
  ownerId: string
): Promise<EkoNailsBackupPayload> {
  const existing = await findExistingDriveBackupFile(accessToken);
  if (!existing) {
    throw new Error('DRIVE_BACKUP_NOT_FOUND');
  }

  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(existing.id)}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (res.status === 401 || res.status === 403) {
    throw new Error('DRIVE_AUTH_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(`Google Drive ჩამოტვირთვა ვერ შესრულდა (${res.status})`);
  }

  const rawJson: unknown = await res.json();
  const validated = validateBackupPayload(rawJson, ownerId);
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  return validated.data;
}

/**
 * Triggers a local JSON file download for offline backup.
 */
export function downloadBackupJsonLocally(payload: EkoNailsBackupPayload): void {
  const dateStamp = payload.exportedAt.slice(0, 10);
  const fileName = `ekonails-backup-${dateStamp}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Reads and validates an uploaded local ეკოNail JSON backup file.
 */
export async function readLocalBackupJsonFile(
  file: File,
  ownerId: string
): Promise<EkoNailsBackupPayload> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('JSON ფაილი ვერ წაიკითხა — ფორმატი დაზიანებულია');
  }
  const validated = validateBackupPayload(parsed, ownerId);
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  return validated.data;
}
