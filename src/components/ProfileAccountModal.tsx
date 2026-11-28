import React, {useEffect, useRef, useState} from 'react';
import {User} from 'firebase/auth';
import {doc, serverTimestamp, setDoc, updateDoc} from 'firebase/firestore';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  Lock,
  Phone,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {OperationType, db, handleFirestoreError} from '../firebase';
import {CURRENT_TOS_VERSION, UserProfile} from '../types';

interface ProfileAccountModalProps {
  user: User;
  profile: UserProfile | null;
  forceCompletion: boolean;
  onClose: () => void;
  onSaved: (updated: Partial<UserProfile>) => void;
}

function formatUsPhoneDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (ten.length === 10) {
    return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
  }
  return raw;
}

function normalizePhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return '';
}

async function resizeAvatarToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas image processing unavailable.'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        let dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        if (dataUrl.length > 42000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.58);
        }
        if (dataUrl.length > 44000) {
          reject(new Error('Image is still too large after compression. Choose a simpler photo.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const ProfileAccountModal: React.FC<ProfileAccountModalProps> = ({
  user,
  profile,
  forceCompletion,
  onClose,
  onSaved,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [displayName, setDisplayName] = useState(
    profile?.displayName || user.displayName || 'Rio Rider'
  );
  const [photoURL, setPhotoURL] = useState(
    profile?.photoURL ?? user.photoURL ?? ''
  );
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [phoneInput, setPhoneInput] = useState(
    profile?.phone ? formatUsPhoneDisplay(profile.phone) : ''
  );
  const [verifiedPhone, setVerifiedPhone] = useState(
    profile?.phoneVerified && profile?.phone ? profile.phone : ''
  );
  const [phoneVerifiedAt, setPhoneVerifiedAt] = useState(profile?.phoneVerifiedAt || '');

  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const [tosAccepted, setTosAccepted] = useState(Boolean(profile?.tosAccepted));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || user.displayName || 'Rio Rider');
      setPhotoURL(profile.photoURL ?? user.photoURL ?? '');
      if (profile.phone) {
        setPhoneInput(formatUsPhoneDisplay(profile.phone));
      }
      if (profile.phoneVerified && profile.phone) {
        setVerifiedPhone(profile.phone);
        setPhoneVerifiedAt(profile.phoneVerifiedAt || '');
      }
      setTosAccepted(Boolean(profile.tosAccepted));
    }
  }, [profile, user.displayName, user.photoURL]);

  const normalizedInputPhone = normalizePhoneDigits(phoneInput);
  const isCurrentPhoneVerified =
    Boolean(verifiedPhone) && normalizedInputPhone === verifiedPhone;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError('Please choose a JPEG, PNG, or WebP image.');
      return;
    }
    try {
      const dataUrl = await resizeAvatarToDataUrl(file);
      setPhotoURL(dataUrl);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSendOtp = async () => {
    setPhoneError(null);
    setPreviewOtp(null);
    if (!normalizedInputPhone) {
      setPhoneError('Enter a valid 10-digit US cell phone number first.');
      return;
    }
    setSendingOtp(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/auth/phone/send-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({phone: normalizedInputPhone}),
      });
      const data = await res.json();
      if (!res.ok) {
        setPhoneError(data.error || 'Could not send confirmation code.');
        return;
      }
      setOtpSent(true);
      if (data.deliveryMode === 'preview_code' && data.previewCode) {
        setPreviewOtp(String(data.previewCode));
      }
    } catch {
      setPhoneError('Network error sending verification code.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    setPhoneError(null);
    if (!normalizedInputPhone || !/^\d{6}$/.test(otpCode.trim())) {
      setPhoneError('Enter the 6-digit confirmation code.');
      return;
    }
    setVerifyingOtp(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/auth/phone/verify-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({phone: normalizedInputPhone, code: otpCode.trim()}),
      });
      const data = await res.json();
      if (!res.ok || !data.verified) {
        setPhoneError(data.error || 'Invalid verification code.');
        return;
      }
      setVerifiedPhone(data.phone);
      setPhoneVerifiedAt(data.verifiedAt);
      setOtpSent(false);
      setOtpCode('');
      setPreviewOtp(null);
    } catch {
      setPhoneError('Network error confirming cell phone.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);

    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setSaveError('Please enter your display name.');
      return;
    }
    if (!isCurrentPhoneVerified) {
      setSaveError('Please confirm your cell phone number with the 6-digit code before continuing.');
      return;
    }
    if (!tosAccepted) {
      setSaveError('You must accept the Use At Your Own Risk Terms of Service to continue.');
      return;
    }

    setSaving(true);
    const nextTosAt = profile?.tosAcceptedAt || new Date().toISOString();
    const nextPhoneAt = phoneVerifiedAt || new Date().toISOString();
    const userPath = `users/${user.uid}`;

    try {
      if (profile) {
        await updateDoc(doc(db, userPath), {
          displayName: trimmedName,
          photoURL: photoURL || '',
          phone: verifiedPhone,
          phoneVerified: true,
          phoneVerifiedAt: nextPhoneAt,
          tosAccepted: true,
          tosVersion: CURRENT_TOS_VERSION,
          tosAcceptedAt: nextTosAt,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, userPath), {
          uid: user.uid,
          displayName: trimmedName,
          email: user.email || '',
          photoURL: photoURL || '',
          role: 'rider',
          phone: verifiedPhone,
          phoneVerified: true,
          phoneVerifiedAt: nextPhoneAt,
          tosAccepted: true,
          tosVersion: CURRENT_TOS_VERSION,
          tosAcceptedAt: nextTosAt,
          preferredPayment: 'cash_stripe_deposit',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      onSaved({
        displayName: trimmedName,
        photoURL: photoURL || '',
        phone: verifiedPhone,
        phoneVerified: true,
        phoneVerifiedAt: nextPhoneAt,
        tosAccepted: true,
        tosVersion: CURRENT_TOS_VERSION,
        tosAcceptedAt: nextTosAt,
      });
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-[#E5E0D8] rounded-2xl max-w-lg w-full p-5 md:p-6 shadow-xl space-y-5 my-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-[#0D7377]">
              Rio Rides Account &amp; Safety Verification
            </div>
            <h3 className="text-lg font-bold text-zinc-900 mt-0.5">
              {forceCompletion
                ? 'Complete Sign-Up Verification'
                : 'Profile Photo, Cell Phone & Terms'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100"
            aria-label="Close profile dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-5">
          {/* Personal Profile Picture Section */}
          <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-3">
            <div className="flex items-center gap-4">
              <div className="relative w-16 h-16 rounded-2xl overflow-hidden bg-[#0D7377]/10 border border-[#E5E0D8] flex items-center justify-center shrink-0">
                {photoURL ? (
                  <img
                    src={photoURL}
                    alt="Your Rio Rides profile"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-lg font-bold text-[#0D7377]">
                    {(displayName || 'R').slice(0, 1).toUpperCase()}
                  </span>
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="text-sm font-semibold text-zinc-900">
                  Personal Profile Picture
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D7377] hover:bg-[#09595C] text-white text-xs font-semibold transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Upload Photo</span>
                  </button>
                  {user.photoURL && photoURL !== user.photoURL && (
                    <button
                      type="button"
                      onClick={() => setPhotoURL(user.photoURL || '')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E0D8] bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Use Google Photo</span>
                    </button>
                  )}
                  {photoURL && (
                    <button
                      type="button"
                      onClick={() => setPhotoURL('')}
                      className="text-xs text-zinc-500 hover:text-red-600 px-1.5 py-1"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {photoError && (
              <div className="text-xs text-red-600 font-medium">{photoError}</div>
            )}

            <p className="text-[11px] text-zinc-500 flex items-start gap-1.5 leading-relaxed">
              <Lock className="w-3.5 h-3.5 text-[#0D7377] shrink-0 mt-0.5" />
              <span>
                Only the profile picture you explicitly select above is saved and shown to your
                driver on active rides. Rio Rides never accesses your phone&apos;s photo library
                automatically.
              </span>
            </p>
          </div>

          {/* Display Name */}
          <div>
            <label className="text-xs font-medium text-zinc-600 block mb-1">
              Full Name (shown to your Rio Rides driver)
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={120}
              required
              className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:outline-none focus:border-[#0D7377]"
            />
          </div>

          {/* Cell Phone Confirmation */}
          <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                <Phone className="w-3.5 h-3.5 text-[#0D7377]" />
                <span>Cell Phone Confirmation (Required)</span>
              </span>
              {isCurrentPhoneVerified ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0D7377]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Confirmed</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C25E28]">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Verification Needed</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => {
                  setPhoneInput(e.target.value);
                  setOtpSent(false);
                  setPreviewOtp(null);
                  setPhoneError(null);
                }}
                placeholder="(505) 555-0199"
                className="flex-1 min-w-[180px] rounded-xl border border-[#E5E0D8] bg-white px-3.5 py-2 text-sm font-mono text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-[#0D7377]"
              />
              {!isCurrentPhoneVerified && (
                <button
                  type="button"
                  disabled={sendingOtp || !normalizedInputPhone}
                  onClick={() => void handleSendOtp()}
                  className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                >
                  {sendingOtp ? 'Sending...' : otpSent ? 'Resend Code' : 'Send Code'}
                </button>
              )}
            </div>

            {otpSent && !isCurrentPhoneVerified && (
              <div className="space-y-2.5 pt-2 border-t border-[#E5E0D8]">
                {previewOtp && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    Preview SMS Code: <strong className="font-mono tracking-wider">{previewOtp}</strong>{' '}
                    <span className="text-amber-700">(Add Twilio keys in Secrets for live carrier texts)</span>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="6-digit code"
                    className="flex-1 rounded-xl border border-[#E5E0D8] bg-white px-3.5 py-2 text-sm font-mono tracking-widest text-zinc-900 focus:outline-none focus:border-[#0D7377]"
                  />
                  <button
                    type="button"
                    disabled={verifyingOtp || otpCode.length !== 6}
                    onClick={() => void handleVerifyOtp()}
                    className="px-4 py-2 rounded-xl bg-[#0D7377] hover:bg-[#09595C] disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    {verifyingOtp ? 'Checking...' : 'Confirm'}
                  </button>
                </div>
              </div>
            )}

            {phoneError && (
              <div className="text-xs text-red-600 font-medium">{phoneError}</div>
            )}
          </div>

          {/* Use At Your Own Risk Terms of Service */}
          <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                <FileText className="w-3.5 h-3.5 text-[#C25E28]" />
                <span>Terms of Service — Use At Your Own Risk</span>
              </span>
              <span className="text-[11px] font-mono text-zinc-500">v1</span>
            </div>

            <div className="max-h-32 overflow-y-auto rounded-lg bg-white border border-[#E5E0D8] p-3 text-[11px] text-zinc-600 space-y-2 leading-relaxed">
              <p className="font-semibold text-zinc-900 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-[#C25E28] shrink-0" />
                <span>USE AT YOUR OWN RISK &amp; ASSUMPTION OF LIABILITY</span>
              </p>
              <p>
                Rio Rides operates independent passenger shuttle and local courier services across
                Veguita, Rio Grande Estates, Belen, and Albuquerque, NM. By creating an account,
                booking a ride, or sending a package, you acknowledge and agree that all travel,
                pickups, dropoffs, and courier deliveries are undertaken strictly <strong>at your
                own risk</strong>.
              </p>
              <p>
                To the fullest extent permitted by New Mexico law, Rio Rides and its operator are
                not liable for weather delays, unpaved rural road conditions in Rio Grande Estates,
                traffic incidents, or indirect/consequential damages. In an emergency, always dial
                911 directly.
              </p>
              <p>
                <strong>Deposits, Payments &amp; Refunds:</strong> Cash bookings require a $10
                Stripe security deposit. If a trip issue or cancellation occurs, passengers may
                request a full or partial refund from My Trips for driver review.
              </p>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-zinc-800 cursor-pointer">
              <input
                type="checkbox"
                checked={tosAccepted}
                onChange={(e) => setTosAccepted(e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 text-[#0D7377] focus:ring-[#0D7377]"
              />
              <span>
                I confirm this is my cell phone number and accept the Rio Rides{' '}
                <strong>Use At Your Own Risk</strong> Terms of Service.
              </span>
            </label>
          </div>

          {saveError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {saveError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-[#E5E0D8] text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              {forceCompletion ? 'Later' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#0D7377] hover:bg-[#09595C] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{saving ? 'Saving Profile...' : 'Save & Confirm Account'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
