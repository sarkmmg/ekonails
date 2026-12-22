import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ChatAttachment,
  DirectChatMessage,
  DirectChatMode,
  DirectChatSenderRole,
  DirectChatThread,
} from '../types';
import {
  getFirebaseInstances,
  handleFirestoreError,
  OperationType,
} from './firebase';

function clampStr(val: string | undefined, max: number): string {
  return String(val ?? '').slice(0, max);
}

function timestampToIso(val: unknown): string {
  if (typeof val === 'string' && val.trim()) return val;
  if (typeof val === 'number' && Number.isFinite(val)) return new Date(val).toISOString();
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as Timestamp).toMillis === 'function'
  ) {
    return new Date((val as Timestamp).toMillis()).toISOString();
  }
  if (
    val &&
    typeof val === 'object' &&
    'seconds' in val &&
    typeof (val as { seconds: number }).seconds === 'number'
  ) {
    return new Date((val as { seconds: number }).seconds * 1000).toISOString();
  }
  return new Date().toISOString();
}

function mapDirectChatThread(id: string, data: Record<string, unknown>): DirectChatThread {
  const role: DirectChatSenderRole =
    data.lastMessageSenderRole === 'admin' ? 'admin' : 'customer';
  const mode: DirectChatMode = data.mode === 'ai' ? 'ai' : 'admin';
  return {
    id: String(data.id || id),
    customerUid: String(data.customerUid || id),
    customerName: String(data.customerName || 'მომხმარებელი'),
    customerEmail: String(data.customerEmail || ''),
    customerPhone: String(data.customerPhone || ''),
    lastMessageText: String(data.lastMessageText || ''),
    lastMessageSenderRole: role,
    lastMessageAt: timestampToIso(data.lastMessageAt),
    unreadByAdmin: Math.max(0, Number(data.unreadByAdmin) || 0),
    unreadByCustomer: Math.max(0, Number(data.unreadByCustomer) || 0),
    mode,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function sanitizeMessageAttachmentsForCloud(attachments: ChatAttachment[]): ChatAttachment[] {
  return attachments.slice(0, 4).map((att) => ({
    id: clampStr(att.id, 64),
    name: clampStr(att.name, 120),
    mimeType: clampStr(att.mimeType, 80),
    sizeBytes: Math.max(0, Math.min(20_000_000, Math.round(Number(att.sizeBytes) || 0))),
    kind: att.kind === 'image' ? 'image' : 'file',
    ...(att.dataUrl ? { dataUrl: clampStr(att.dataUrl, 160_000) } : {}),
    ...(att.textContent ? { textContent: clampStr(att.textContent, 3000) } : {}),
  }));
}

function mapDirectChatMessage(
  id: string,
  chatId: string,
  data: Record<string, unknown>
): DirectChatMessage {
  const role: DirectChatSenderRole = data.senderRole === 'admin' ? 'admin' : 'customer';
  const rawAtts = Array.isArray(data.attachments) ? (data.attachments as Record<string, unknown>[]) : [];
  const attachments: ChatAttachment[] = rawAtts.slice(0, 4).map((raw, idx) => ({
    id: String(raw?.id || `att-${idx}`),
    name: String(raw?.name || 'ფაილი'),
    mimeType: String(raw?.mimeType || 'application/octet-stream'),
    sizeBytes: Number(raw?.sizeBytes) || 0,
    kind: raw?.kind === 'image' ? 'image' : 'file',
    dataUrl: typeof raw?.dataUrl === 'string' ? raw.dataUrl : undefined,
    textContent: typeof raw?.textContent === 'string' ? raw.textContent : undefined,
  }));

  return {
    id: String(data.id || id),
    chatId: String(data.chatId || chatId),
    senderUid: String(data.senderUid || ''),
    senderName: String(data.senderName || (role === 'admin' ? 'ეკოNail' : 'მომხმარებელი')),
    senderRole: role,
    text: String(data.text || ''),
    attachments,
    createdAt: timestampToIso(data.createdAt),
  };
}

export function subscribeAdminDirectChats(
  onThreads: (threads: DirectChatThread[]) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onThreads([]);
    return () => {};
  }
  const path = 'direct_chats';
  return onSnapshot(
    query(collection(db, path), limit(50)),
    (snap) => {
      const threads = snap.docs
        .map((d) => mapDirectChatThread(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.lastMessageAt || '').localeCompare(a.lastMessageAt || ''));
      onThreads(threads);
    },
    (err) => {
      if (onError) onError(err as Error);
    }
  );
}

export function subscribeCustomerDirectChatThread(
  chatId: string,
  onThread: (thread: DirectChatThread | null) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db || !chatId) {
    onThread(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'direct_chats', chatId),
    (snap) => {
      if (!snap.exists()) {
        onThread(null);
        return;
      }
      onThread(mapDirectChatThread(snap.id, snap.data() as Record<string, unknown>));
    },
    (err) => {
      if (onError) onError(err as Error);
    }
  );
}

export function subscribeDirectChatMessages(
  chatId: string,
  onMessages: (messages: DirectChatMessage[]) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db || !chatId) {
    onMessages([]);
    return () => {};
  }
  const path = `direct_chats/${chatId}/messages`;
  return onSnapshot(
    query(collection(db, 'direct_chats', chatId, 'messages'), where('chatId', '==', chatId), limit(100)),
    (snap) => {
      const items = snap.docs
        .map((d) => mapDirectChatMessage(d.id, chatId, d.data() as Record<string, unknown>))
        .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
      onMessages(items);
    },
    (err) => {
      if (onError) onError(err as Error);
    }
  );
}

export async function sendDirectChatMessageCloud(params: {
  chatId: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  senderUid: string;
  senderName: string;
  senderRole: DirectChatSenderRole;
  text: string;
  attachments?: ChatAttachment[];
}): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db) return;

  const {
    chatId,
    customerName,
    customerEmail = '',
    customerPhone = '',
    senderUid,
    senderName,
    senderRole,
    text,
    attachments = [],
  } = params;

  const cleanText = clampStr(text.trim(), 2000);
  const cleanAttachments = sanitizeMessageAttachmentsForCloud(attachments);
  if (!cleanText && cleanAttachments.length === 0) return;

  const previewText = clampStr(
    cleanText ||
      (cleanAttachments[0]?.kind === 'image'
        ? '📷 ფოტო'
        : `📎 ${cleanAttachments[0]?.name || 'ფაილი'}`),
    500
  );

  const threadRef = doc(db, 'direct_chats', chatId);
  const messageId = `dmsg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const msgRef = doc(db, 'direct_chats', chatId, 'messages', messageId);

  let existingThread: DirectChatThread | null = null;
  try {
    const snap = await getDoc(threadRef);
    if (snap.exists()) {
      existingThread = mapDirectChatThread(snap.id, snap.data() as Record<string, unknown>);
    }
  } catch {
    existingThread = null;
  }

  const batch = writeBatch(db);
  const nowTs = serverTimestamp();

  if (!existingThread) {
    batch.set(threadRef, {
      id: chatId,
      customerUid: chatId,
      customerName: clampStr(customerName.trim() || 'მომხმარებელი', 120),
      customerEmail: clampStr(customerEmail.trim().toLowerCase(), 160),
      customerPhone: clampStr(customerPhone.trim(), 30),
      lastMessageText: previewText,
      lastMessageSenderRole: senderRole,
      lastMessageAt: nowTs,
      unreadByAdmin: senderRole === 'customer' ? 1 : 0,
      unreadByCustomer: senderRole === 'admin' ? 1 : 0,
      mode: 'admin' as DirectChatMode,
      createdAt: nowTs,
      updatedAt: nowTs,
    });
  } else {
    batch.set(
      threadRef,
      {
        customerName: clampStr(customerName.trim() || existingThread.customerName || 'მომხმარებელი', 120),
        customerEmail: clampStr(customerEmail.trim().toLowerCase() || existingThread.customerEmail, 160),
        customerPhone: clampStr(customerPhone.trim() || existingThread.customerPhone, 30),
        lastMessageText: previewText,
        lastMessageSenderRole: senderRole,
        lastMessageAt: nowTs,
        unreadByAdmin:
          senderRole === 'customer' ? Math.min(999, existingThread.unreadByAdmin + 1) : 0,
        unreadByCustomer:
          senderRole === 'admin' ? Math.min(999, existingThread.unreadByCustomer + 1) : 0,
        mode: 'admin' as DirectChatMode,
        updatedAt: nowTs,
      },
      { merge: true }
    );
  }

  batch.set(msgRef, {
    id: messageId,
    chatId,
    senderUid,
    senderName: clampStr(senderName.trim() || (senderRole === 'admin' ? 'ეკოNail' : 'მომხმარებელი'), 120),
    senderRole,
    text: cleanText,
    attachments: cleanAttachments,
    createdAt: nowTs,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `direct_chats/${chatId}/messages/${messageId}`);
  }
}

export async function setDirectChatModeCloud(params: {
  chatId: string;
  mode: DirectChatMode;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  actorRole?: DirectChatSenderRole;
}): Promise<void> {
  const { db } = getFirebaseInstances();
  const {
    chatId,
    mode,
    customerName = 'მომხმარებელი',
    customerEmail = '',
    customerPhone = '',
    actorRole = 'admin',
  } = params;
  if (!db || !chatId) return;

  const path = `direct_chats/${chatId}`;
  const threadRef = doc(db, 'direct_chats', chatId);
  let exists = false;
  try {
    const snap = await getDoc(threadRef);
    exists = snap.exists();
  } catch {
    exists = false;
  }

  try {
    if (exists) {
      await setDoc(
        threadRef,
        {
          mode,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      const nowTs = serverTimestamp();
      await setDoc(threadRef, {
        id: chatId,
        customerUid: chatId,
        customerName: clampStr(customerName.trim() || 'მომხმარებელი', 120),
        customerEmail: clampStr(customerEmail.trim().toLowerCase(), 160),
        customerPhone: clampStr(customerPhone.trim(), 30),
        lastMessageText: '',
        lastMessageSenderRole: actorRole,
        lastMessageAt: nowTs,
        unreadByAdmin: 0,
        unreadByCustomer: 0,
        mode,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markDirectChatReadCloud(
  chatId: string,
  readerRole: DirectChatSenderRole
): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db || !chatId) return;
  const path = `direct_chats/${chatId}`;
  try {
    await setDoc(
      doc(db, 'direct_chats', chatId),
      readerRole === 'admin'
        ? { unreadByAdmin: 0, updatedAt: serverTimestamp() }
        : { unreadByCustomer: 0, updatedAt: serverTimestamp() },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
