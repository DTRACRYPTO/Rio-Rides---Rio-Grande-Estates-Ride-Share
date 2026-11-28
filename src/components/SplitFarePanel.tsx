import React, {useEffect, useState} from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Link2,
  Share2,
  Users,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {OperationType, db, handleFirestoreError} from '../firebase';
import {
  CASHAPP_TAG,
  PAYPAL_RECIPIENT,
  PaymentMethod,
  RideRecord,
  SplitInviteRecord,
  SplitShareRecord,
  ZONE_PRESETS,
  buildSplitInviteUrl,
} from '../types';

interface SplitInviteModalProps {
  splitCode: string;
  currentUserId: string;
  currentUserName: string;
  currentUserEmail: string;
  isSignedIn: boolean;
  stripeConfigured: boolean;
  onRequireSignIn: () => Promise<void>;
  onClose: () => void;
  onJoinedSplit: (rideId: string, riderName: string, amountOwed: number) => void;
}

export const SplitInviteModal: React.FC<SplitInviteModalProps> = ({
  splitCode,
  currentUserId,
  currentUserName,
  currentUserEmail,
  isSignedIn,
  stripeConfigured,
  onRequireSignIn,
  onClose,
  onJoinedSplit,
}) => {
  const [invite, setInvite] = useState<SplitInviteRecord | null>(null);
  const [existingShare, setExistingShare] = useState<SplitShareRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('stripe_card');
  const [paymentRef, setPaymentRef] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!isSignedIn) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    getDoc(doc(db, 'splitInvites', splitCode))
      .then(async (snap) => {
        if (!active) return;
        if (!snap.exists()) {
          setErrorMsg('This split-fare invite link could not be found or has expired.');
          setLoading(false);
          return;
        }
        const data = snap.data() as SplitInviteRecord;
        setInvite(data);

        try {
          const shareSnap = await getDoc(
            doc(db, 'rides', data.rideId, 'splitShares', currentUserId)
          );
          if (active && shareSnap.exists()) {
            const share = shareSnap.data() as SplitShareRecord;
            setExistingShare(share);
            setPaymentMethod(share.paymentMethod);
            if (share.paymentReference) {
              setPaymentRef(share.paymentReference);
            }
          }
        } catch {
          // Safe fallback if share does not exist yet
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) {
          setErrorMsg('Unable to load this split-fare invite. Please sign in and retry.');
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [splitCode, isSignedIn, currentUserId]);

  const handleJoinAndPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite || !isSignedIn) return;
    setSubmitting(true);
    setStatusNotice(null);

    try {
      const shareRef = doc(db, 'rides', invite.rideId, 'splitShares', currentUserId);
      const isOrganizer = invite.organizerId === currentUserId;
      const isNewParticipant = !existingShare;

      if (isNewParticipant && invite.joinedCount >= invite.splitCount) {
        setErrorMsg('All split-fare spots for this ride have already been claimed.');
        setSubmitting(false);
        return;
      }

      const initialPaymentStatus: 'pending' | 'paid' =
        (paymentMethod === 'paypal' || paymentMethod === 'cashapp') &&
        paymentRef.trim().length >= 3
          ? 'paid'
          : 'pending';

      if (existingShare) {
        await updateDoc(shareRef, {
          paymentMethod,
          paymentStatus:
            existingShare.paymentStatus === 'paid' ? 'paid' : initialPaymentStatus,
          paymentReference: paymentRef.trim() || existingShare.paymentReference || '',
          updatedAt: serverTimestamp(),
        });
      } else {
        const sharePayload: SplitShareRecord = {
          shareId: currentUserId,
          rideId: invite.rideId,
          splitCode: invite.splitCode,
          organizerId: invite.organizerId,
          userId: currentUserId,
          riderName: currentUserName || 'Rio Co-Rider',
          amountOwed: invite.perPersonShare,
          paymentMethod,
          paymentStatus: initialPaymentStatus,
          ...(paymentRef.trim() ? {paymentReference: paymentRef.trim()} : {}),
        };
        await setDoc(shareRef, {
          ...sharePayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (!isOrganizer && invite.status === 'active') {
          await updateDoc(doc(db, 'splitInvites', invite.splitCode), {
            joinedCount: invite.joinedCount + 1,
            updatedAt: serverTimestamp(),
          });
          setInvite((prev) =>
            prev ? {...prev, joinedCount: prev.joinedCount + 1} : prev
          );
        }
      }

      setExistingShare({
        shareId: currentUserId,
        rideId: invite.rideId,
        splitCode: invite.splitCode,
        organizerId: invite.organizerId,
        userId: currentUserId,
        riderName: currentUserName || 'Rio Co-Rider',
        amountOwed: invite.perPersonShare,
        paymentMethod,
        paymentStatus: initialPaymentStatus,
        paymentReference: paymentRef.trim() || undefined,
      });

      onJoinedSplit(invite.rideId, currentUserName || 'Co-Rider', invite.perPersonShare);

      if (paymentMethod === 'stripe_card') {
        const preset = ZONE_PRESETS[invite.zone];
        const basePlusExtra = preset.basePrice + Math.max(0, invite.passengers - 1) * 5;
        const impliedTip = Math.max(0, Math.round((invite.totalFare - basePlusExtra) * 100) / 100);

        const res = await fetch('/api/payments/create-checkout-session', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            rideId: invite.rideId,
            zone: invite.zone,
            passengers: invite.passengers,
            tipAmount: impliedTip,
            paymentType: 'split_share',
            customAmountDollars: invite.perPersonShare,
            splitShareUid: currentUserId,
            riderEmail: currentUserEmail,
            pickupAddress: invite.pickupAddress,
            dropoffAddress: invite.dropoffAddress,
          }),
        });
        const checkout = await res.json();
        if (checkout.configured && checkout.url) {
          window.location.assign(checkout.url);
          return;
        }
        setStatusNotice(
          checkout.message ||
            'Your split share is reserved. Configure STRIPE_SECRET_KEY in Settings -> Secrets to open Stripe Checkout.'
        );
      } else {
        setStatusNotice(
          initialPaymentStatus === 'paid'
            ? `Your $${invite.perPersonShare.toFixed(2)} share is confirmed and recorded.`
            : `You joined the split ride for $${invite.perPersonShare.toFixed(2)}. Complete your payment reference or settle at pickup.`
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `rides/${invite.rideId}/splitShares`);
      setErrorMsg('Could not save your split fare share. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const paypalShareUrl = invite
    ? `https://www.paypal.com/cgi-bin/webscr?cmd=_xclick&business=${encodeURIComponent(
        PAYPAL_RECIPIENT
      )}&amount=${invite.perPersonShare.toFixed(2)}&currency_code=USD&item_name=${encodeURIComponent(
        `Rio Rides Split Fare (${ZONE_PRESETS[invite.zone].shortLabel})`
      )}`
    : '#';

  const cashAppShareUrl = invite
    ? `https://cash.app/${CASHAPP_TAG}/${invite.perPersonShare.toFixed(2)}`
    : '#';

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border border-[#E5E0D8] rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0D7377]">
              <Users className="w-4 h-4" />
              <span>Rio Rides Split Fare Invite</span>
            </div>
            <h2 className="text-xl font-bold text-zinc-900 mt-1">
              Join Ride &amp; Pay Your Share
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-[#F3F1EC]"
            aria-label="Close split fare invite"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isSignedIn ? (
          <div className="p-5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] text-center space-y-3">
            <p className="text-sm text-zinc-700">
              Sign in with Google to view the trip details for invite{' '}
              <strong className="font-mono text-zinc-900">{splitCode}</strong> and pay your
              calculated fare share.
            </p>
            <button
              type="button"
              onClick={() => void onRequireSignIn()}
              className="px-5 py-2.5 rounded-xl bg-[#0D7377] hover:bg-[#09595C] text-white text-sm font-semibold"
            >
              Sign In with Google
            </button>
          </div>
        ) : loading ? (
          <div className="py-8 text-center text-sm text-zinc-500">
            Loading split fare details...
          </div>
        ) : errorMsg ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            {errorMsg}
          </div>
        ) : invite ? (
          <form onSubmit={handleJoinAndPay} className="space-y-4">
            <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-2.5">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Organized by {invite.organizerName}</span>
                <span className="font-mono tabular-nums font-semibold text-zinc-700">
                  {invite.joinedCount} / {invite.splitCount} riders joined
                </span>
              </div>
              <div className="text-sm font-semibold text-zinc-900">
                {ZONE_PRESETS[invite.zone].label}
              </div>
              <div className="text-xs text-zinc-600 space-y-1">
                <div>From: {invite.pickupAddress}</div>
                <div>To: {invite.dropoffAddress}</div>
              </div>
              <div className="pt-2.5 border-t border-[#E5E0D8] flex items-baseline justify-between">
                <span className="text-xs text-zinc-600">
                  Total ${invite.totalFare.toFixed(2)} ÷ {invite.splitCount} riders
                </span>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-xs text-zinc-500">Your Exact Portion</div>
                  <div className="text-2xl font-bold text-[#0D7377]">
                    ${invite.perPersonShare.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>

            {existingShare?.paymentStatus === 'paid' ? (
              <div className="p-4 rounded-xl bg-[#0D7377]/10 border border-[#0D7377]/30 flex items-center gap-2.5 text-sm text-[#0D7377] font-medium">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>
                  Your ${existingShare.amountOwed.toFixed(2)} split fare share is marked paid (
                  {existingShare.paymentMethod.replace(/_/g, ' ')}).
                </span>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="text-xs font-medium text-zinc-600">
                    Choose how to pay your ${invite.perPersonShare.toFixed(2)} portion
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      {id: 'stripe_card' as PaymentMethod, label: 'Stripe Card'},
                      {id: 'paypal' as PaymentMethod, label: `PayPal (${PAYPAL_RECIPIENT})`},
                      {id: 'cashapp' as PaymentMethod, label: `Cash App ${CASHAPP_TAG}`},
                      {id: 'cash_stripe_deposit' as PaymentMethod, label: 'Cash at Pickup'},
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPaymentMethod(opt.id)}
                        className={`text-left p-2.5 rounded-xl border text-xs font-medium transition-colors ${
                          paymentMethod === opt.id
                            ? 'border-[#0D7377] bg-[#0D7377]/5 text-zinc-900 ring-1 ring-[#0D7377]'
                            : 'border-[#E5E0D8] bg-white text-zinc-600 hover:bg-[#FAF9F6]'
                        }`}
                      >
                        <div className="truncate">{opt.label}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {paymentMethod === 'paypal' && (
                  <div className="p-3 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-600 truncate">
                        Send to <strong className="font-mono">{PAYPAL_RECIPIENT}</strong>
                      </span>
                      <a
                        href={paypalShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D7377] text-white shrink-0"
                      >
                        <span>Pay ${invite.perPersonShare.toFixed(2)}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="Enter PayPal transaction ID to mark paid"
                      className="w-full rounded-lg border border-[#E5E0D8] bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                )}

                {paymentMethod === 'cashapp' && (
                  <div className="p-3 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-600">
                        Cash App Tag: <strong className="font-mono">{CASHAPP_TAG}</strong>
                      </span>
                      <a
                        href={cashAppShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D7377] text-white shrink-0"
                      >
                        <span>Open Cash App (${invite.perPersonShare.toFixed(2)})</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="Enter Cash App confirmation note to mark paid"
                      className="w-full rounded-lg border border-[#E5E0D8] bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                )}

                {statusNotice && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    {statusNotice}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 px-4 rounded-xl bg-[#0D7377] hover:bg-[#09595C] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 min-h-[44px]"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'Saving Split Share...'
                      : paymentMethod === 'stripe_card' && stripeConfigured
                        ? `Join & Pay $${invite.perPersonShare.toFixed(2)} via Stripe`
                        : `Confirm My $${invite.perPersonShare.toFixed(2)} Share`}
                  </span>
                </button>
              </>
            )}
          </form>
        ) : null}
      </div>
    </div>
  );
};

interface SplitFareCardProps {
  ride: RideRecord;
  currentUserId: string;
  compact?: boolean;
}

export const SplitFareCard: React.FC<SplitFareCardProps> = ({
  ride,
  currentUserId,
  compact = false,
}) => {
  const [invite, setInvite] = useState<SplitInviteRecord | null>(null);
  const [shares, setShares] = useState<SplitShareRecord[]>([]);
  const [copied, setCopied] = useState(false);

  const splitCode = ride.splitCode;

  useEffect(() => {
    if (!ride.splitEnabled || !splitCode || !currentUserId) return;

    const unsubInvite = onSnapshot(
      doc(db, 'splitInvites', splitCode),
      (snap) => {
        if (snap.exists()) {
          setInvite(snap.data() as SplitInviteRecord);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `splitInvites/${splitCode}`)
    );

    const shareField = ride.riderId === currentUserId ? 'organizerId' : 'userId';
    const sharesQuery = query(
      collection(db, 'rides', ride.rideId, 'splitShares'),
      where(shareField, '==', currentUserId)
    );
    const unsubShares = onSnapshot(
      sharesQuery,
      (snap) => {
        setShares(snap.docs.map((d) => d.data() as SplitShareRecord));
      },
      (err) =>
        handleFirestoreError(err, OperationType.LIST, `rides/${ride.rideId}/splitShares`)
    );

    return () => {
      unsubInvite();
      unsubShares();
    };
  }, [ride.splitEnabled, ride.rideId, ride.riderId, splitCode, currentUserId]);

  if (!ride.splitEnabled || !splitCode) return null;

  const inviteUrl = buildSplitInviteUrl(ride.rideId, splitCode);
  const splitCount = invite?.splitCount ?? ride.splitCount ?? 2;
  const perPersonShare =
    invite?.perPersonShare ??
    ride.perPersonShare ??
    Math.round((ride.totalFare / splitCount) * 100) / 100;
  const joinedCount = invite?.joinedCount ?? Math.max(1, shares.length);

  const handleCopyLink = () => {
    navigator.clipboard?.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Split Rio Rides Fare',
          text: `Join our Rio Rides trip (${ZONE_PRESETS[ride.zone].shortLabel}) — your share is $${perPersonShare.toFixed(2)}.`,
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    handleCopyLink();
  };

  const handleToggleInviteStatus = async () => {
    if (!invite || invite.organizerId !== currentUserId) return;
    try {
      await updateDoc(doc(db, 'splitInvites', splitCode), {
        status: invite.status === 'active' ? 'closed' : 'active',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `splitInvites/${splitCode}`);
    }
  };

  return (
    <div
      className={`rounded-2xl border border-[#E5E0D8] bg-[#FAF9F6] ${
        compact ? 'p-3.5 space-y-2.5' : 'p-4 md:p-5 space-y-3.5 bg-white shadow-sm'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link2 className="w-4 h-4 text-[#0D7377]" />
          <span className="text-sm font-semibold text-zinc-900">
            Split Fare ({splitCount} ways · ${perPersonShare.toFixed(2)} each)
          </span>
        </div>
        <span className="text-xs font-mono tabular-nums text-zinc-600">
          {joinedCount} / {splitCount} joined
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          readOnly
          value={inviteUrl}
          aria-label="Split fare invite link"
          className="flex-1 min-w-[180px] rounded-lg border border-[#E5E0D8] bg-white px-2.5 py-1.5 text-xs font-mono text-zinc-700"
        />
        <button
          type="button"
          onClick={handleCopyLink}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-[#E5E0D8] hover:bg-[#F3F1EC] text-xs font-semibold text-zinc-800"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#0D7377]" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy Link'}</span>
        </button>
        <button
          type="button"
          onClick={() => void handleNativeShare()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0D7377] hover:bg-[#09595C] text-xs font-semibold text-white"
        >
          <Share2 className="w-3.5 h-3.5" />
          <span>Invite</span>
        </button>
      </div>

      {!compact && shares.length > 0 && (
        <div className="pt-2 border-t border-[#E5E0D8] space-y-1.5">
          {shares.map((s) => (
            <div
              key={s.shareId}
              className="flex items-center justify-between text-xs text-zinc-700"
            >
              <span className="font-medium truncate">
                {s.riderName} {s.userId === s.organizerId ? '(Organizer)' : ''}
              </span>
              <span className="font-mono tabular-nums shrink-0">
                ${s.amountOwed.toFixed(2)} ·{' '}
                <strong
                  className={
                    s.paymentStatus === 'paid' ? 'text-[#0D7377]' : 'text-[#C25E28]'
                  }
                >
                  {s.paymentStatus}
                </strong>
              </span>
            </div>
          ))}
        </div>
      )}

      {!compact && invite && invite.organizerId === currentUserId && (
        <div className="flex items-center justify-between pt-2 border-t border-[#E5E0D8] text-xs text-zinc-500">
          <span>Invite status: {invite.status}</span>
          <button
            type="button"
            onClick={() => void handleToggleInviteStatus()}
            className="text-zinc-700 hover:text-zinc-900 underline font-medium"
          >
            {invite.status === 'active' ? 'Close Invite Link' : 'Reopen Invite Link'}
          </button>
        </div>
      )}
    </div>
  );
};
