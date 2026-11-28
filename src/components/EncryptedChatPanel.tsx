import React, {useEffect, useRef, useState} from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {Lock, Send, Shield, Timer, Trash2} from 'lucide-react';
import {OperationType, db, handleFirestoreError} from '../firebase';
import {EncryptedMessageRecord} from '../types';
import {decryptRideMessage, encryptRideMessage} from '../utils/crypto';

interface DecryptedMessage {
  messageId: string;
  senderId: string;
  senderName: string;
  plaintext: string;
  expiresAtMs: number;
  ttlSeconds: number;
}

interface EncryptedChatPanelProps {
  rideId: string;
  currentUserId: string;
  currentUserName: string;
  passengerLabel?: string;
  quickReplies?: string[];
  tall?: boolean;
  onSendSignal?: (expiresAtMs: number) => void;
  onReceiveEncryptedAlert?: (senderName: string) => void;
}

export const EncryptedChatPanel: React.FC<EncryptedChatPanelProps> = ({
  rideId,
  currentUserId,
  currentUserName,
  passengerLabel,
  quickReplies,
  tall = false,
  onSendSignal,
  onReceiveEncryptedAlert,
}) => {
  const [messages, setMessages] = useState<DecryptedMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [ttlSeconds, setTtlSeconds] = useState<number>(600);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [sending, setSending] = useState(false);
  const prevCountRef = useRef<number>(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Live 1s countdown ticker for expiring messages
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!rideId || !currentUserId) return;
    prevCountRef.current = 0;

    const messagesPath = `rides/${rideId}/messages`;
    const q = query(collection(db, messagesPath), orderBy('createdAt', 'asc'));

    let initialLoad = true;
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => d.data() as EncryptedMessageRecord);
        const now = Date.now();

        // Purge expired documents in Firestore automatically
        docs.forEach((m) => {
          if (m.expiresAtMs <= now) {
            void deleteDoc(doc(db, messagesPath, m.messageId)).catch(() => {});
          }
        });

        const validDocs = docs.filter((m) => m.expiresAtMs > now);

        Promise.all(
          validDocs.map(async (m) => ({
            messageId: m.messageId,
            senderId: m.senderId,
            senderName: m.senderName,
            plaintext: await decryptRideMessage(rideId, m.ciphertext, m.iv),
            expiresAtMs: m.expiresAtMs,
            ttlSeconds: m.ttlSeconds,
          }))
        ).then((decoded) => {
          if (!initialLoad && decoded.length > prevCountRef.current) {
            const latest = decoded[decoded.length - 1];
            if (latest && latest.senderId !== currentUserId) {
              onReceiveEncryptedAlert?.(latest.senderName);
            }
          }
          initialLoad = false;
          prevCountRef.current = decoded.length;
          setMessages(decoded);
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, messagesPath);
      }
    );

    return () => unsubscribe();
  }, [rideId, currentUserId]);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [messages.length]);

  const sendPlaintext = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;

    setSending(true);
    try {
      const {ciphertext, iv} = await encryptRideMessage(rideId, text);
      const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const expiresAtMs = Date.now() + ttlSeconds * 1000;
      const msgPath = `rides/${rideId}/messages/${messageId}`;

      await setDoc(doc(db, msgPath), {
        messageId,
        rideId,
        senderId: currentUserId,
        senderName: currentUserName,
        ciphertext,
        iv,
        ttlSeconds,
        expiresAtMs,
        createdAt: serverTimestamp(),
      });

      onSendSignal?.(expiresAtMs);
      setDraft('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `rides/${rideId}/messages`);
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendPlaintext(draft);
  };

  const handleManualDelete = async (messageId: string) => {
    try {
      await deleteDoc(doc(db, `rides/${rideId}/messages/${messageId}`));
    } catch {
      // Ignore if already purged
    }
  };

  const activeMessages = messages.filter((m) => m.expiresAtMs > nowMs);

  const formatRemaining = (sec: number) => {
    if (sec >= 3600) return `${Math.ceil(sec / 3600)}h left`;
    if (sec >= 90) return `${Math.ceil(sec / 60)}m left`;
    return `${sec}s left`;
  };

  return (
    <div className="bg-white border border-[#E5E0D8] rounded-2xl overflow-hidden shadow-sm">
      <div className="px-4 py-3 bg-[#FAF9F6] border-b border-[#E5E0D8] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#0D7377]" />
          <span className="text-sm font-semibold text-zinc-900">
            {passengerLabel
              ? `Encrypted Chat · ${passengerLabel}`
              : 'Encrypted Expiring Messages'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-zinc-500">
          <Lock className="w-3.5 h-3.5 text-[#0D7377]" />
          <span>AES-256-GCM · Auto-Destruct</span>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        className={`p-4 space-y-3 overflow-y-auto bg-white ${
          tall ? 'h-72 lg:h-80' : 'max-h-64'
        }`}
      >
        {activeMessages.length === 0 ? (
          <div className="py-6 text-center text-xs text-zinc-500">
            {passengerLabel
              ? `Direct encrypted messenger with ${passengerLabel}. Messages are encrypted in-browser with AES-256-GCM and self-destruct when the timer reaches 0.`
              : 'Send gate codes, Rio Grande Estates landmarks, or delivery notes. Messages are encrypted in your browser and self-destruct when the timer reaches 0s.'}
          </div>
        ) : (
          activeMessages.map((msg) => {
            const isMine = msg.senderId === currentUserId;
            const remainingSec = Math.max(0, Math.ceil((msg.expiresAtMs - nowMs) / 1000));
            return (
              <div
                key={msg.messageId}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${
                    isMine
                      ? 'bg-[#0D7377] text-white'
                      : 'bg-[#F3F1EC] text-zinc-900 border border-[#E5E0D8]'
                  }`}
                >
                  <div className="text-xs opacity-75 mb-0.5">{msg.senderName}</div>
                  <p className="break-words">{msg.plaintext}</p>
                </div>
                <div className="mt-1 flex items-center gap-2 text-[11px] font-mono tabular-nums text-zinc-500">
                  <span className="inline-flex items-center gap-1">
                    <Timer className="w-3 h-3" />
                    {formatRemaining(remainingSec)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleManualDelete(msg.messageId)}
                    className="hover:text-red-600 transition-colors"
                    title="Wipe message now"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={handleSend} className="p-3 bg-[#FAF9F6] border-t border-[#E5E0D8] space-y-2.5">
        {quickReplies && quickReplies.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {quickReplies.map((reply) => (
              <button
                key={reply}
                type="button"
                disabled={sending}
                onClick={() => void sendPlaintext(reply)}
                className="px-2.5 py-1 rounded-lg bg-white border border-[#E5E0D8] hover:border-[#0D7377] text-[11px] font-medium text-zinc-700 hover:text-[#0D7377] transition-colors"
              >
                {reply}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-zinc-600 font-medium">Self-destruct timer:</span>
          <div className="flex items-center gap-1">
            {[
              {label: '30s', sec: 30},
              {label: '2m', sec: 120},
              {label: '10m', sec: 600},
              {label: '1h', sec: 3600},
              {label: '24h', sec: 86400},
            ].map((opt) => (
              <button
                key={opt.sec}
                type="button"
                onClick={() => setTtlSeconds(opt.sec)}
                className={`px-2 py-1 rounded-lg font-mono text-xs border transition-colors ${
                  ttlSeconds === opt.sec
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-700 border-[#E5E0D8] hover:bg-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              passengerLabel
                ? `Message ${passengerLabel} (encrypted)...`
                : 'Write an encrypted message...'
            }
            maxLength={500}
            className="flex-1 rounded-xl border border-[#E5E0D8] bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-[#0D7377]"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="px-4 py-2.5 rounded-xl bg-[#0D7377] text-white text-sm font-medium hover:bg-[#09595C] disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 min-h-[42px]"
          >
            <Send className="w-4 h-4" />
            <span>Send</span>
          </button>
        </div>
      </form>
    </div>
  );
};
