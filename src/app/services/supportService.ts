import { 
  collection, 
  addDoc, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  doc, 
  updateDoc,
  deleteDoc,
  writeBatch
} from '@/app/shims/firestore';
import { db } from '../firebase';

export type SupportCategory = 
  | 'geral' 
  | 'tecnico' 
  | 'pagamentos' 
  | 'utilizacao' 
  | 'comercial' 
  | 'prioritario';

export interface SupportCategoryInfo {
  id: SupportCategory;
  label: string;
  shortLabel: string;
  icon: string;
  description: string;
  color: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
}

export const SUPPORT_CATEGORIES: SupportCategoryInfo[] = [
  {
    id: 'geral',
    label: 'Suporte Geral',
    shortLabel: 'Geral',
    icon: '🛠️',
    description: 'Atendimento normal e dúvidas gerais',
    color: 'amber',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-700',
    badgeBorder: 'border-amber-200'
  },
  {
    id: 'tecnico',
    label: 'Suporte Técnico',
    shortLabel: 'Técnico',
    icon: '⚙️',
    description: 'Problemas técnicos, erros, sincronização, instalação e funcionamento',
    color: 'blue',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    badgeBorder: 'border-blue-200'
  },
  {
    id: 'pagamentos',
    label: 'Suporte de Pagamentos',
    shortLabel: 'Pagamentos',
    icon: '💳',
    description: 'Planos, pagamentos, ativações, renovações e comprovativos',
    color: 'emerald',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    badgeBorder: 'border-emerald-200'
  },
  {
    id: 'utilizacao',
    label: 'Suporte de Utilização',
    shortLabel: 'Utilização',
    icon: '📦',
    description: 'Ajuda para utilizar estoque, vendas, dívidas, recibos e demais funcionalidades',
    color: 'purple',
    badgeBg: 'bg-purple-50',
    badgeText: 'text-purple-700',
    badgeBorder: 'border-purple-200'
  },
  {
    id: 'comercial',
    label: 'Atendimento Comercial',
    shortLabel: 'Comercial',
    icon: '🤝',
    description: 'Dúvidas de pessoas interessadas em adquirir o aplicativo, planos, preços e teste',
    color: 'indigo',
    badgeBg: 'bg-indigo-50',
    badgeText: 'text-indigo-700',
    badgeBorder: 'border-indigo-200'
  },
  {
    id: 'prioritario',
    label: 'Atendimento Prioritário',
    shortLabel: 'Prioritário',
    icon: '🚨',
    description: 'Problemas graves que impedem o cliente de utilizar normalmente o sistema',
    color: 'red',
    badgeBg: 'bg-red-50',
    badgeText: 'text-red-700',
    badgeBorder: 'border-red-200'
  }
];

export interface SupportMessage {
  id?: string;
  chatUid: string;       // User/Shop UID that owns this support thread
  senderUid: string;     // UID of person sending message
  senderRole: 'user' | 'admin';
  senderName: string;
  shopName?: string;
  senderPhoto?: string;
  text: string;
  imageUrl?: string;
  category?: SupportCategory;
  timestamp: number;
  readByAdmin: boolean;
  readByUser: boolean;
  readAt?: number;
  senderHasSubscription?: boolean;
  
  // Modern Chat Features
  edited?: boolean;
  editedAt?: number;
  deletedForAll?: boolean;
  deletedAt?: number;
  replyTo?: {
    id: string;
    senderName: string;
    text: string;
  };
}

/**
 * Send a message in a support thread
 */
export async function sendSupportMessage(params: {
  chatUid: string;
  senderUid: string;
  senderRole: 'user' | 'admin';
  senderName: string;
  shopName?: string;
  senderPhoto?: string;
  text: string;
  imageUrl?: string;
  category?: SupportCategory;
  senderHasSubscription?: boolean;
  replyTo?: { id: string; senderName: string; text: string };
}): Promise<string> {
  const {
    chatUid,
    senderUid,
    senderRole,
    senderName,
    shopName,
    senderPhoto,
    text,
    imageUrl,
    category,
    senderHasSubscription,
    replyTo
  } = params;

  const msgData: Omit<SupportMessage, 'id'> = {
    chatUid,
    senderUid,
    senderRole,
    senderName,
    shopName: shopName || '',
    senderPhoto: senderPhoto || '',
    text: text.trim(),
    imageUrl: imageUrl || '',
    ...(category ? { category } : {}),
    timestamp: Date.now(),
    readByAdmin: senderRole === 'admin',
    readByUser: senderRole === 'user',
    senderHasSubscription: senderHasSubscription !== undefined ? senderHasSubscription : true,
    ...(replyTo ? { replyTo } : {})
  };

  const docRef = await addDoc(collection(db, 'support_messages'), msgData);
  return docRef.id;
}

/**
 * Edit an existing support message
 */
export async function editSupportMessage(messageId: string, newText: string): Promise<void> {
  if (!messageId || !newText.trim()) return;
  const msgRef = doc(db, 'support_messages', messageId);
  await updateDoc(msgRef, {
    text: newText.trim(),
    edited: true,
    editedAt: Date.now()
  });
}

/**
 * Delete a support message synchronized across both sides (Admin & User)
 */
export async function deleteSupportMessage(
  messageId: string
): Promise<void> {
  if (!messageId) return;
  const msgRef = doc(db, 'support_messages', messageId);
  // Delete document directly to guarantee synchronized real removal on both sides
  await deleteDoc(msgRef);
}

/**
 * Check whether a message is still eligible for editing.
 * MANDATORY RULE:
 * - Admin message can be edited BEFORE it is viewed by the user (readByUser is false).
 * - User message can be edited BEFORE it is viewed by the admin (readByAdmin is false).
 * - Once viewed by recipient, editing is STRICTLY DISABLED.
 */
export function canEditMessage(
  msg: SupportMessage,
  isMe: boolean
): boolean {
  if (!isMe || msg.deletedForAll || !msg.id) return false;

  if (msg.senderRole === 'admin') {
    // Admin message: only editable before user views it
    return !msg.readByUser;
  } else {
    // User message: only editable before admin views it
    return !msg.readByAdmin;
  }
}

/**
 * Send a mass broadcast message to multiple shops individually
 */
export async function sendMassSupportMessage(params: {
  targetChatUids: string[];
  senderUid: string;
  senderName: string;
  senderPhoto?: string;
  text: string;
  imageUrl?: string;
}): Promise<number> {
  const { targetChatUids, senderUid, senderName, senderPhoto, text, imageUrl } = params;
  if (!targetChatUids || targetChatUids.length === 0) return 0;

  const batchSize = 450;
  let sentCount = 0;

  for (let i = 0; i < targetChatUids.length; i += batchSize) {
    const chunk = targetChatUids.slice(i, i + batchSize);
    const batch = writeBatch(db);

    for (const chatUid of chunk) {
      const docRef = doc(collection(db, 'support_messages'));
      const msgData: SupportMessage = {
        chatUid,
        senderUid,
        senderRole: 'admin',
        senderName,
        senderPhoto: senderPhoto || '',
        text: text.trim(),
        imageUrl: imageUrl || '',
        timestamp: Date.now(),
        readByAdmin: true,
        readByUser: false
      };
      batch.set(docRef, msgData);
      sentCount++;
    }

    await batch.commit();
  }

  return sentCount;
}

/**
 * Subscribe to real-time messages for a specific user thread
 */
export function subscribeToUserSupportMessages(
  chatUid: string,
  onUpdate: (messages: SupportMessage[]) => void,
  onError?: (err: any) => void
): () => void {
  const q = query(
    collection(db, 'support_messages'),
    where('chatUid', '==', chatUid),
    orderBy('timestamp', 'asc')
  );

  return onSnapshot(
    q,
    (snap) => {
      const messages: SupportMessage[] = [];
      snap.forEach((docSnap) => {
        messages.push({
          id: docSnap.id,
          ...(docSnap.data() as Omit<SupportMessage, 'id'>)
        });
      });
      onUpdate(messages);
    },
    (err) => {
      console.warn('Error in subscribeToUserSupportMessages:', err);
      if (onError) onError(err);
    }
  );
}

/**
 * Subscribe to ALL support messages for the Admin
 */
export function subscribeToAllSupportMessages(
  onUpdate: (messages: SupportMessage[]) => void,
  onError?: (err: any) => void
): () => void {
  const q = query(
    collection(db, 'support_messages'),
    orderBy('timestamp', 'asc')
  );

  return onSnapshot(
    q,
    (snap) => {
      const messages: SupportMessage[] = [];
      snap.forEach((docSnap) => {
        messages.push({
          id: docSnap.id,
          ...(docSnap.data() as Omit<SupportMessage, 'id'>)
        });
      });
      onUpdate(messages);
    },
    (err) => {
      console.warn('Error in subscribeToAllSupportMessages:', err);
      if (onError) onError(err);
    }
  );
}

/**
 * Mark unread messages as read in a chat thread
 */
export async function markSupportMessagesAsRead(
  chatUid: string,
  roleToMark: 'user' | 'admin',
  messages: SupportMessage[],
  aliasMap?: Map<string, string>
) {
  const targetUid = aliasMap?.get(chatUid) || chatUid;
  const unreadDocs = messages.filter((m) => {
    const msgUid = aliasMap?.get(m.chatUid) || m.chatUid;
    const isSameThread = msgUid === targetUid || m.chatUid === chatUid;

    if (roleToMark === 'user') {
      return isSameThread && m.senderRole === 'admin' && !m.readByUser && m.id;
    } else {
      return isSameThread && m.senderRole === 'user' && !m.readByAdmin && m.id;
    }
  });

  if (unreadDocs.length === 0) return;

  const batch = writeBatch(db);
  unreadDocs.forEach((m) => {
    if (m.id) {
      const docRef = doc(db, 'support_messages', m.id);
      batch.update(
        docRef, 
        roleToMark === 'user' 
          ? { readByUser: true, readAt: Date.now() } 
          : { readByAdmin: true, readAt: Date.now() }
      );
    }
  });

  try {
    await batch.commit();
  } catch (e) {
    console.warn('Failed to mark support messages as read:', e);
  }
}

/**
 * Helper to compress image file to compact Base64
 */
export function compressImageFile(file: File, maxWidth = 1000, quality = 0.75): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(event.target?.result as string);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.onerror = (err) => reject(err);
      img.src = event.target?.result as string;
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}
