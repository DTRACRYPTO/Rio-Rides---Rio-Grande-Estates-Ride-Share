import React, {useState} from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  DollarSign,
  ExternalLink,
  HeartHandshake,
  Link2,
  Package,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  CASHAPP_TAG,
  DriverSchedule,
  LOCAL_PICKUP_PRESETS,
  PAYPAL_RECIPIENT,
  PaymentMethod,
  RideZone,
  STRIPE_DEPOSIT_AMOUNT,
  ZONE_PRESETS,
  calculateRioFare,
  calculateSplitShare,
} from '../types';
import {PlaceSearchInput, SelectedLocation} from './PlaceSearchInput';

interface BookingPanelProps {
  zone: RideZone;
  onZoneChange: (zone: RideZone) => void;
  pickup: SelectedLocation;
  onPickupChange: (loc: SelectedLocation) => void;
  dropoff: SelectedLocation;
  onDropoffChange: (loc: SelectedLocation) => void;
  passengers: number;
  onPassengersChange: (count: number) => void;
  tipAmount: number;
  onTipChange: (tip: number) => void;
  selectedSchedule: DriverSchedule | null;
  onClearSchedule: () => void;
  isSignedIn: boolean;
  isOnboardingComplete: boolean;
  onOpenOnboarding: () => void;
  onRequireSignIn: () => Promise<void>;
  onSubmitBooking: (payload: {
    serviceType: 'ride' | 'delivery';
    paymentMethod: PaymentMethod;
    scheduledFor: string;
    paymentReference: string;
    planType?: 'weekly' | 'monthly';
    splitEnabled: boolean;
    splitCount: number;
  }) => Promise<{stripeUrl?: string; stripeNotice?: string; splitInviteUrl?: string} | void>;
  submitting: boolean;
  stripeConfigured: boolean;
}

export const BookingPanel: React.FC<BookingPanelProps> = ({
  zone,
  onZoneChange,
  pickup,
  onPickupChange,
  dropoff,
  onDropoffChange,
  passengers,
  onPassengersChange,
  tipAmount,
  onTipChange,
  selectedSchedule,
  onClearSchedule,
  isSignedIn,
  isOnboardingComplete,
  onOpenOnboarding,
  onRequireSignIn,
  onSubmitBooking,
  submitting,
  stripeConfigured,
}) => {
  const [serviceType, setServiceType] = useState<'ride' | 'delivery'>('ride');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash_stripe_deposit');
  const [pickupTiming, setPickupTiming] = useState<'now' | 'scheduled'>(
    selectedSchedule ? 'scheduled' : 'now'
  );
  const [scheduledDateTime, setScheduledDateTime] = useState<string>(() => {
    const dt = new Date(Date.now() + 2 * 3600 * 1000);
    return dt.toISOString().slice(0, 16);
  });
  const [planType, setPlanType] = useState<'weekly' | 'monthly'>('weekly');
  const [customTipInput, setCustomTipInput] = useState('');
  const [paymentRefInput, setPaymentRefInput] = useState('');
  const [copiedCashApp, setCopiedCashApp] = useState(false);
  const [copiedPayPal, setCopiedPayPal] = useState(false);
  const [copiedSplitLink, setCopiedSplitLink] = useState(false);
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitCount, setSplitCount] = useState(2);
  const [generatedSplitUrl, setGeneratedSplitUrl] = useState<string | null>(null);
  const [bookingFeedback, setBookingFeedback] = useState<string | null>(null);

  const fare = calculateRioFare(zone, passengers, tipAmount);
  const splitBreakdown = calculateSplitShare(fare.totalFare, splitCount);
  const effectivePayTotal = splitEnabled ? splitBreakdown.organizerShare : fare.totalFare;
  const depositRequired = paymentMethod === 'cash_stripe_deposit' ? STRIPE_DEPOSIT_AMOUNT : 0;
  const cashDueToDriver = Math.max(0, effectivePayTotal - depositRequired);

  const effectiveTiming = selectedSchedule ? 'scheduled' : pickupTiming;

  const handleToggleSplit = () => {
    const next = !splitEnabled;
    setSplitEnabled(next);
    setGeneratedSplitUrl(null);
    if (next) {
      if (passengers < 2) {
        onPassengersChange(2);
        setSplitCount(2);
      } else {
        setSplitCount(Math.min(6, Math.max(2, passengers)));
      }
    }
  };

  const handleCopy = (text: string, target: 'cashapp' | 'paypal' | 'split') => {
    navigator.clipboard?.writeText(text);
    if (target === 'cashapp') {
      setCopiedCashApp(true);
      setTimeout(() => setCopiedCashApp(false), 2000);
    } else if (target === 'paypal') {
      setCopiedPayPal(true);
      setTimeout(() => setCopiedPayPal(false), 2000);
    } else {
      setCopiedSplitLink(true);
      setTimeout(() => setCopiedSplitLink(false), 2000);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookingFeedback(null);
    setGeneratedSplitUrl(null);

    if (!isSignedIn) {
      await onRequireSignIn();
      return;
    }

    if (!isOnboardingComplete) {
      onOpenOnboarding();
      return;
    }

    const scheduledForStr = selectedSchedule
      ? `${selectedSchedule.dateStr} ${selectedSchedule.startTime} (${selectedSchedule.driverName})`
      : effectiveTiming === 'scheduled'
        ? scheduledDateTime.replace('T', ' ')
        : 'Immediate Pickup';

    const res = await onSubmitBooking({
      serviceType,
      paymentMethod,
      scheduledFor: scheduledForStr,
      paymentReference: paymentRefInput.trim(),
      planType,
      splitEnabled,
      splitCount,
    });

    if (res?.splitInviteUrl) {
      setGeneratedSplitUrl(res.splitInviteUrl);
    }
    if (res?.stripeUrl) {
      window.location.assign(res.stripeUrl);
      return;
    }
    if (res?.stripeNotice) {
      setBookingFeedback(res.stripeNotice);
    }
  };

  const paypalUrl = `https://www.paypal.com/cgi-bin/webscr?cmd=_xclick&business=${encodeURIComponent(
    PAYPAL_RECIPIENT
  )}&amount=${effectivePayTotal.toFixed(2)}&currency_code=USD&item_name=${encodeURIComponent(
    `Rio Rides ${ZONE_PRESETS[zone].shortLabel} (${passengers} pax + $${fare.tipAmount.toFixed(2)} tip)`
  )}`;

  const cashAppUrl = `https://cash.app/${CASHAPP_TAG}/${effectivePayTotal.toFixed(2)}`;

  return (
    <form
      onSubmit={handleConfirm}
      className="bg-white border border-[#E5E0D8] rounded-2xl p-5 md:p-6 shadow-sm space-y-6"
    >
      {/* Service Type Switcher */}
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[#F3F1EC] border border-[#E5E0D8]">
          <button
            type="button"
            onClick={() => setServiceType('ride')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              serviceType === 'ride'
                ? 'bg-white text-zinc-900 shadow-sm'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Passenger Ride
          </button>
          <button
            type="button"
            onClick={() => setServiceType('delivery')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              serviceType === 'delivery'
                ? 'bg-white text-zinc-900 shadow-sm'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Courier Delivery</span>
          </button>
        </div>

        <span className="text-xs text-zinc-500 font-mono tabular-nums">
          Flat Zone Rates
        </span>
      </div>

      {/* Zone Selector with Exact Flat Pricing */}
      <div>
        <div className="text-xs font-medium text-zinc-600 mb-2">
          1. Select Destination Zone ($5 each additional person)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {(['veguita', 'belen', 'albuquerque'] as RideZone[]).map((z) => {
            const preset = ZONE_PRESETS[z];
            const active = zone === z;
            return (
              <button
                key={z}
                type="button"
                onClick={() => onZoneChange(z)}
                className={`text-left p-3.5 rounded-xl border transition-all ${
                  active
                    ? 'border-[#0D7377] bg-[#0D7377]/5 ring-1 ring-[#0D7377]'
                    : 'border-[#E5E0D8] bg-[#FAF9F6] hover:bg-[#F3F1EC]'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-900">
                    {preset.shortLabel}
                  </span>
                  <span className="text-base font-bold font-mono tabular-nums text-[#0D7377]">
                    ${preset.basePrice}
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-500">+$5 per extra rider</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Pickup & Dropoff Inputs */}
      <div className="space-y-4">
        <PlaceSearchInput
          label="2. Pickup Address (Veguita / Rio Grande Estates)"
          placeholder="Enter street address or tap a local landmark"
          value={pickup}
          onSelect={onPickupChange}
          presets={LOCAL_PICKUP_PRESETS}
          allowUseMyLocation={true}
        />

        <PlaceSearchInput
          label={`3. Dropoff Destination (${ZONE_PRESETS[zone].shortLabel})`}
          placeholder="Enter destination address in Veguita, Belen, or Albuquerque"
          value={dropoff}
          onSelect={onDropoffChange}
          presets={[
            {
              label: ZONE_PRESETS[zone].shortLabel + ' Default',
              ...ZONE_PRESETS[zone].defaultDropoff,
            },
          ]}
        />
      </div>

      {/* Passengers + Timing */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700">
              <Users className="w-4 h-4 text-[#0D7377]" />
              <span>{serviceType === 'ride' ? 'Passengers' : 'Items / Stops'}</span>
            </span>
            <span className="text-xs font-mono tabular-nums text-zinc-500">
              +${fare.extraPassengerFee} extra
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => onPassengersChange(Math.max(1, passengers - 1))}
              className="w-10 h-10 rounded-lg border border-[#E5E0D8] bg-white text-lg font-semibold text-zinc-800 hover:bg-[#F3F1EC]"
              aria-label="Decrease passengers"
            >
              -
            </button>
            <span className="text-lg font-bold font-mono tabular-nums text-zinc-900">
              {passengers} {passengers === 1 ? 'person' : 'people'}
            </span>
            <button
              type="button"
              onClick={() => onPassengersChange(Math.min(6, passengers + 1))}
              className="w-10 h-10 rounded-lg border border-[#E5E0D8] bg-white text-lg font-semibold text-zinc-800 hover:bg-[#F3F1EC]"
              aria-label="Increase passengers"
            >
              +
            </button>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8]">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700">
              <Clock className="w-4 h-4 text-[#0D7377]" />
              <span>Pickup Timing</span>
            </span>
            {selectedSchedule && (
              <button
                type="button"
                onClick={onClearSchedule}
                className="text-xs text-[#C25E28] hover:underline"
              >
                Clear Slot
              </button>
            )}
          </div>

          {selectedSchedule ? (
            <div className="text-xs text-zinc-800 font-medium">
              <div>{selectedSchedule.driverName}</div>
              <div className="text-zinc-500 font-mono tabular-nums mt-0.5">
                {selectedSchedule.dateStr} · {selectedSchedule.startTime}–{selectedSchedule.endTime}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPickupTiming('now')}
                  className={`py-1.5 px-2 rounded-lg text-xs font-medium border ${
                    pickupTiming === 'now'
                      ? 'bg-white border-[#0D7377] text-zinc-900'
                      : 'border-transparent text-zinc-600 hover:bg-white/60'
                  }`}
                >
                  Pickup Now
                </button>
                <button
                  type="button"
                  onClick={() => setPickupTiming('scheduled')}
                  className={`py-1.5 px-2 rounded-lg text-xs font-medium border ${
                    pickupTiming === 'scheduled'
                      ? 'bg-white border-[#0D7377] text-zinc-900'
                      : 'border-transparent text-zinc-600 hover:bg-white/60'
                  }`}
                >
                  Schedule
                </button>
              </div>
              {pickupTiming === 'scheduled' && (
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <input
                    type="datetime-local"
                    value={scheduledDateTime}
                    onChange={(e) => setScheduledDateTime(e.target.value)}
                    className="w-full rounded-lg border border-[#E5E0D8] bg-white px-2 py-1 text-xs font-mono text-zinc-800"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Dedicated Driver Tip Section */}
      <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-[#C25E28]" />
            <span className="text-sm font-semibold text-zinc-900">
              Leave a Tip for Your Driver
            </span>
          </div>
          <span className="text-xs font-medium text-zinc-500">
            100% goes to your driver
          </span>
        </div>

        <div className="grid grid-cols-5 gap-2">
          {[0, 5, 10, 15, Math.round((fare.baseFare + fare.extraPassengerFee) * 0.2)].map(
            (presetAmt, idx) => {
              const isPct = idx === 4;
              const isSelected = tipAmount === presetAmt && !customTipInput;
              return (
                <button
                  key={`${presetAmt}_${idx}`}
                  type="button"
                  onClick={() => {
                    setCustomTipInput('');
                    onTipChange(presetAmt);
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-mono tabular-nums font-semibold border transition-colors ${
                    isSelected
                      ? 'bg-[#C25E28] text-white border-[#C25E28]'
                      : 'bg-white text-zinc-800 border-[#E5E0D8] hover:bg-[#F3F1EC]'
                  }`}
                >
                  {isPct ? `20% ($${presetAmt})` : `$${presetAmt}`}
                </button>
              );
            }
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <DollarSign className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="number"
              min="0"
              max="500"
              step="1"
              value={customTipInput}
              onChange={(e) => {
                setCustomTipInput(e.target.value);
                const val = Number(e.target.value);
                if (Number.isFinite(val) && val >= 0) {
                  onTipChange(val);
                } else if (e.target.value === '') {
                  onTipChange(0);
                }
              }}
              placeholder="Custom tip amount (e.g. 20)"
              className="w-full rounded-lg border border-[#E5E0D8] bg-white pl-8 pr-3 py-2 text-xs font-mono text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-[#C25E28]"
            />
          </div>
          <span className="text-xs font-mono tabular-nums text-zinc-700 font-semibold">
            Tip: ${fare.tipAmount.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Split Fare With Co-Riders */}
      <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#0D7377]" />
            <div>
              <div className="text-sm font-semibold text-zinc-900">
                Split Fare with Co-Riders
              </div>
              <div className="text-xs text-zinc-500">
                Generate an invite link and split the fare automatically
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={splitEnabled}
            onClick={handleToggleSplit}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              splitEnabled ? 'bg-[#0D7377]' : 'bg-zinc-300'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                splitEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {splitEnabled && (
          <div className="pt-2.5 border-t border-[#E5E0D8] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-700">
                Number of riders splitting fare:
              </span>
              <div className="flex items-center gap-1">
                {[2, 3, 4, 5, 6].map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => {
                      setSplitCount(count);
                      if (passengers < count) {
                        onPassengersChange(count);
                      }
                    }}
                    className={`w-8 h-8 rounded-lg text-xs font-mono font-semibold border transition-colors ${
                      splitCount === count
                        ? 'bg-[#0D7377] text-white border-[#0D7377]'
                        : 'bg-white text-zinc-700 border-[#E5E0D8] hover:bg-[#F3F1EC]'
                    }`}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-white border border-[#E5E0D8] text-xs font-mono tabular-nums">
              <div>
                <div className="text-zinc-500 font-sans">Your Portion</div>
                <div className="text-base font-bold text-[#0D7377] mt-0.5">
                  ${splitBreakdown.organizerShare.toFixed(2)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-zinc-500 font-sans">
                  Each Co-Rider ({splitCount - 1} invite{splitCount - 1 > 1 ? 's' : ''})
                </div>
                <div className="text-base font-bold text-zinc-900 mt-0.5">
                  ${splitBreakdown.perPersonShare.toFixed(2)}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Payment Methods: PayPal, Cash App, Cash + Stripe Deposit, Stripe Card & Recurring */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-600">
            4. Payment &amp; Deposit Security
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-[#0D7377] font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Stripe-Secured</span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {[
            {
              id: 'cash_stripe_deposit' as PaymentMethod,
              title: 'Cash + $10 Stripe Deposit',
              desc: 'Hold seat with $10 card deposit; pay cash at pickup',
            },
            {
              id: 'stripe_card' as PaymentMethod,
              title: 'Card via Stripe',
              desc: 'Instant encrypted card checkout + driver tip',
            },
            {
              id: 'paypal' as PaymentMethod,
              title: 'PayPal',
              desc: PAYPAL_RECIPIENT,
            },
            {
              id: 'cashapp' as PaymentMethod,
              title: 'Cash App',
              desc: `${CASHAPP_TAG} instant transfer`,
            },
            {
              id: 'stripe_recurring' as PaymentMethod,
              title: 'Recurring Commuter Pass',
              desc: 'Weekly / Monthly Valley Pass via Stripe',
            },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPaymentMethod(opt.id)}
              className={`text-left p-3 rounded-xl border transition-all ${
                paymentMethod === opt.id
                  ? 'border-[#0D7377] bg-[#0D7377]/5 ring-1 ring-[#0D7377]'
                  : 'border-[#E5E0D8] bg-white hover:bg-[#FAF9F6]'
              }`}
            >
              <div className="text-xs font-semibold text-zinc-900">{opt.title}</div>
              <div className="text-xs text-zinc-500 mt-0.5 truncate">{opt.desc}</div>
            </button>
          ))}
        </div>

        {/* Dynamic Payment Action Details */}
        {paymentMethod === 'paypal' && (
          <div className="p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-zinc-500">Send PayPal total to: </span>
                <strong className="font-mono text-zinc-900">{PAYPAL_RECIPIENT}</strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(PAYPAL_RECIPIENT, 'paypal')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#E5E0D8] text-zinc-700 hover:bg-zinc-50"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedPayPal ? 'Copied' : 'Copy Email'}</span>
                </button>
                <a
                  href={paypalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D7377] text-white hover:bg-[#09595C]"
                >
                  <span>Pay ${effectivePayTotal.toFixed(2)}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
            <input
              type="text"
              value={paymentRefInput}
              onChange={(e) => setPaymentRefInput(e.target.value)}
              placeholder="Optional PayPal transaction ID or note"
              className="w-full rounded-lg border border-[#E5E0D8] bg-white px-3 py-2 text-xs text-zinc-900"
            />
          </div>
        )}

        {paymentMethod === 'cashapp' && (
          <div className="p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-zinc-500">Cash App Cashtag: </span>
                <strong className="font-mono text-zinc-900">{CASHAPP_TAG}</strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(CASHAPP_TAG, 'cashapp')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#E5E0D8] text-zinc-700 hover:bg-zinc-50"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedCashApp ? 'Copied' : 'Copy $Safeth'}</span>
                </button>
                <a
                  href={cashAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D7377] text-white hover:bg-[#09595C]"
                >
                  <span>Open Cash App (${effectivePayTotal.toFixed(2)})</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
            <input
              type="text"
              value={paymentRefInput}
              onChange={(e) => setPaymentRefInput(e.target.value)}
              placeholder="Optional Cash App confirmation note"
              className="w-full rounded-lg border border-[#E5E0D8] bg-white px-3 py-2 text-xs text-zinc-900"
            />
          </div>
        )}

        {paymentMethod === 'stripe_recurring' && (
          <div className="p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] flex items-center justify-between gap-3 text-xs">
            <span className="text-zinc-700 font-medium">Commuter Pass Cadence:</span>
            <div className="flex items-center gap-1.5">
              {(['weekly', 'monthly'] as const).map((cadence) => (
                <button
                  key={cadence}
                  type="button"
                  onClick={() => setPlanType(cadence)}
                  className={`px-3 py-1.5 rounded-lg font-medium border capitalize ${
                    planType === cadence
                      ? 'bg-white border-[#0D7377] text-zinc-900'
                      : 'border-transparent text-zinc-600'
                  }`}
                >
                  {cadence}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Itemized Fare Summary & Submit */}
      <div className="pt-4 border-t border-[#E5E0D8] space-y-3">
        <div className="space-y-1.5 text-xs text-zinc-600">
          <div className="flex justify-between">
            <span>{ZONE_PRESETS[zone].shortLabel} (1st person)</span>
            <span className="font-mono tabular-nums">${fare.baseFare.toFixed(2)}</span>
          </div>
          {fare.extraPassengerFee > 0 && (
            <div className="flex justify-between">
              <span>Additional passengers ({passengers - 1} × $5)</span>
              <span className="font-mono tabular-nums">${fare.extraPassengerFee.toFixed(2)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Driver tip</span>
            <span className="font-mono tabular-nums text-[#C25E28] font-medium">
              ${fare.tipAmount.toFixed(2)}
            </span>
          </div>
          {paymentMethod === 'cash_stripe_deposit' && (
            <div className="flex justify-between text-zinc-500">
              <span>Stripe security deposit due now / Cash due at pickup</span>
              <span className="font-mono tabular-nums">
                ${depositRequired.toFixed(2)} / ${cashDueToDriver.toFixed(2)}
              </span>
            </div>
          )}
          <div className="flex justify-between pt-2 border-t border-zinc-100 text-base font-bold text-zinc-900">
            <span>{splitEnabled ? `Your Split Share (of $${fare.totalFare.toFixed(2)})` : 'Total Trip Fare'}</span>
            <span className="font-mono tabular-nums">${effectivePayTotal.toFixed(2)}</span>
          </div>
        </div>

        {generatedSplitUrl && (
          <div className="p-3.5 rounded-xl bg-[#0D7377]/5 border border-[#0D7377]/30 space-y-2 text-xs">
            <div className="font-semibold text-[#0D7377]">
              Split Fare Invite Link Ready ({splitCount} ways · ${splitBreakdown.perPersonShare.toFixed(2)} each)
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={generatedSplitUrl}
                className="flex-1 rounded-lg border border-[#E5E0D8] bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-700"
              />
              <button
                type="button"
                onClick={() => handleCopy(generatedSplitUrl, 'split')}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0D7377] text-white font-semibold shrink-0"
              >
                {copiedSplitLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedSplitLink ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
          </div>
        )}

        {bookingFeedback && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>{bookingFeedback}</span>
          </div>
        )}

        {isSignedIn && !isOnboardingComplete && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-[#C25E28] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Confirm Cell Phone &amp; Terms Required</div>
                <div className="text-amber-800 mt-0.5">
                  Verify your cell number and accept the Use At Your Own Risk ToS before booking.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="px-3 py-1.5 rounded-lg bg-[#C25E28] hover:bg-[#a64d1e] text-white font-semibold inline-flex items-center gap-1 shrink-0"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Verify Now</span>
            </button>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3.5 px-5 rounded-xl bg-[#0D7377] hover:bg-[#09595C] disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-colors flex items-center justify-center gap-2 min-h-[48px]"
        >
          <CreditCard className="w-4 h-4" />
          <span>
            {submitting
              ? 'Dispatching Rio Rides...'
              : !isSignedIn
                ? 'Sign In with Google to Book Ride'
                : !isOnboardingComplete
                  ? 'Confirm Cell Phone & Use-At-Own-Risk ToS to Book'
                  : splitEnabled
                    ? `Book & Generate Split Link ($${splitBreakdown.organizerShare.toFixed(2)} your share)`
                    : paymentMethod === 'cash_stripe_deposit'
                      ? stripeConfigured
                        ? `Secure $${depositRequired} Stripe Deposit & Book`
                        : `Book Cash Ride ($${depositRequired} Deposit Pending)`
                      : paymentMethod === 'stripe_card'
                        ? stripeConfigured
                          ? `Pay $${fare.totalFare.toFixed(2)} via Stripe & Book`
                          : `Reserve Card Ride ($${fare.totalFare.toFixed(2)})`
                        : paymentMethod === 'stripe_recurring'
                          ? `Start ${planType} Stripe Commuter Pass`
                          : `Confirm ${serviceType === 'ride' ? 'Ride' : 'Delivery'} ($${fare.totalFare.toFixed(2)})`}
          </span>
        </button>

        {isSignedIn && (
          <div className="text-center text-[11px] text-zinc-500">
            By booking you agree to the{' '}
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="underline hover:text-zinc-800 font-medium"
            >
              Use At Your Own Risk Terms of Service
            </button>
            .
          </div>
        )}
      </div>
    </form>
  );
};
