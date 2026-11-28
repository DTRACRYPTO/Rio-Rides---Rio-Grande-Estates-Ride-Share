import React, {useState} from 'react';
import {AlertCircle, DollarSign, RotateCcw, ShieldCheck, X} from 'lucide-react';
import {RideRecord} from '../types';

interface RefundModalProps {
  mode: 'rider_request' | 'driver_issue';
  ride: RideRecord;
  onClose: () => void;
  onSubmitRiderRequest?: (ride: RideRecord, reason: string) => Promise<void>;
  onSubmitDriverRefund?: (
    ride: RideRecord,
    payload: {
      decision: 'refunded' | 'partial_refunded' | 'declined';
      amountDollars: number;
      reason: string;
      manualReference?: string;
    }
  ) => Promise<void>;
}

const ISSUE_PRESETS = [
  'Driver was delayed or pickup missed',
  'Trip cancelled before pickup — deposit refund',
  'Route or fare discrepancy',
  'Delivery issue or wrong dropoff',
];

export const RefundModal: React.FC<RefundModalProps> = ({
  mode,
  ride,
  onClose,
  onSubmitRiderRequest,
  onSubmitDriverRefund,
}) => {
  const [reason, setReason] = useState(
    ride.refundReason || (mode === 'rider_request' ? ISSUE_PRESETS[0] : 'Service issue resolution refund')
  );
  const [decision, setDecision] = useState<'refunded' | 'partial_refunded' | 'declined'>('refunded');
  const defaultCharge =
    ride.paymentMethod === 'cash_stripe_deposit' && ride.paymentStatus === 'deposit_secured'
      ? ride.depositAmount || 10
      : ride.totalFare;
  const [amountInput, setAmountInput] = useState<string>(defaultCharge.toFixed(2));
  const [manualReference, setManualReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isStripeMethod =
    ride.paymentMethod === 'stripe_card' ||
    ride.paymentMethod === 'cash_stripe_deposit' ||
    ride.paymentMethod === 'stripe_recurring';
  const hasStripeSession = Boolean(
    ride.paymentReference &&
      (ride.paymentReference.startsWith('cs_') || ride.paymentReference.startsWith('pi_'))
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      setErrorMsg('Please describe the issue (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'rider_request' && onSubmitRiderRequest) {
        await onSubmitRiderRequest(ride, trimmedReason);
        onClose();
        return;
      }

      if (mode === 'driver_issue' && onSubmitDriverRefund) {
        const parsedAmount = decision === 'declined' ? 0 : Number(amountInput);
        if (
          decision !== 'declined' &&
          (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > ride.totalFare)
        ) {
          setErrorMsg(`Refund amount must be between $0.01 and $${ride.totalFare.toFixed(2)}.`);
          setSubmitting(false);
          return;
        }
        await onSubmitDriverRefund(ride, {
          decision,
          amountDollars: Math.round(parsedAmount * 100) / 100,
          reason: trimmedReason,
          manualReference: manualReference.trim() || undefined,
        });
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process refund action.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border border-[#E5E0D8] rounded-2xl max-w-md w-full p-5 md:p-6 shadow-xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-[#C25E28]">
              {mode === 'rider_request' ? 'Trip Issue & Refund Request' : 'Issue Passenger Refund'}
            </div>
            <h3 className="text-lg font-bold text-zinc-900 mt-0.5">
              {ride.riderName} · ${ride.totalFare.toFixed(2)}
            </h3>
            <p className="text-xs text-zinc-500 font-mono mt-0.5">
              {ride.rideId} · {ride.paymentMethod.replace(/_/g, ' ')} ({ride.paymentStatus})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100"
            aria-label="Close refund dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'rider_request' ? (
            <>
              <div className="space-y-2">
                <span className="text-xs font-medium text-zinc-600 block">Common Issues</span>
                <div className="flex flex-wrap gap-1.5">
                  {ISSUE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setReason(preset)}
                      className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                        reason === preset
                          ? 'bg-[#C25E28] text-white border-[#C25E28]'
                          : 'bg-[#FAF9F6] text-zinc-700 border-[#E5E0D8] hover:bg-[#F3F1EC]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-600 block mb-1">
                  Describe What Happened
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  maxLength={380}
                  required
                  placeholder="Share details so the Rio Rides driver can review and refund your trip or deposit..."
                  className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:outline-none focus:border-[#0D7377]"
                />
              </div>
            </>
          ) : (
            <>
              {ride.refundStatus === 'requested' && ride.refundReason && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-[#C25E28]" />
                    <span>Passenger Issue Report</span>
                  </div>
                  <p className="text-amber-900">{ride.refundReason}</p>
                </div>
              )}

              <div>
                <span className="text-xs font-medium text-zinc-600 block mb-1.5">
                  Refund Resolution
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    {id: 'refunded' as const, label: 'Full Refund'},
                    {id: 'partial_refunded' as const, label: 'Partial'},
                    {id: 'declined' as const, label: 'Decline'},
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setDecision(opt.id);
                        if (opt.id === 'refunded') {
                          setAmountInput(defaultCharge.toFixed(2));
                        }
                      }}
                      className={`py-2 px-2 rounded-xl text-xs font-semibold border transition-colors ${
                        decision === opt.id
                          ? opt.id === 'declined'
                            ? 'bg-zinc-900 text-white border-zinc-900'
                            : 'bg-[#0D7377] text-white border-[#0D7377]'
                          : 'bg-[#FAF9F6] text-zinc-700 border-[#E5E0D8] hover:bg-[#F3F1EC]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {decision !== 'declined' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-medium text-zinc-600 block mb-1">
                      Refund Amount (max ${ride.totalFare.toFixed(2)})
                    </label>
                    <div className="relative">
                      <DollarSign className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        step="0.01"
                        min="0.50"
                        max={ride.totalFare}
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        required
                        className="w-full rounded-xl border border-[#E5E0D8] bg-white pl-9 pr-3.5 py-2.5 text-sm font-mono text-zinc-900 focus:outline-none focus:border-[#0D7377]"
                      />
                    </div>
                  </div>

                  {isStripeMethod && hasStripeSession ? (
                    <div className="p-3 rounded-xl bg-[#0D7377]/5 border border-[#0D7377]/20 text-xs text-zinc-700 flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#0D7377] shrink-0 mt-0.5" />
                      <span>
                        Paid via Stripe (<span className="font-mono">{ride.paymentReference?.slice(0, 14)}...</span>).
                        Submitting will trigger an automatic Stripe refund if configured.
                      </span>
                    </div>
                  ) : (
                    <div>
                      <label className="text-xs font-medium text-zinc-600 block mb-1">
                        Cash App / PayPal / Cash Refund Reference (optional)
                      </label>
                      <input
                        type="text"
                        value={manualReference}
                        onChange={(e) => setManualReference(e.target.value)}
                        maxLength={180}
                        placeholder="e.g. PayPal txn ID or Cash App receipt"
                        className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3.5 py-2 text-xs text-zinc-900"
                      />
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-zinc-600 block mb-1">
                  Driver Resolution Note (visible to passenger)
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={2}
                  maxLength={380}
                  required
                  className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3.5 py-2 text-xs text-zinc-900 focus:outline-none focus:border-[#0D7377]"
                />
              </div>
            </>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-[#E5E0D8] text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl bg-[#C25E28] hover:bg-[#a64d1e] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>
                {submitting
                  ? 'Processing...'
                  : mode === 'rider_request'
                    ? 'Submit Refund Request'
                    : decision === 'declined'
                      ? 'Save Decline Decision'
                      : `Issue $${Number(amountInput || 0).toFixed(2)} Refund`}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
