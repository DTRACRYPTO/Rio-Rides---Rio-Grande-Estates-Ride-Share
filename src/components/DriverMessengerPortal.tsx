import React, {useEffect, useMemo, useState} from 'react';
import {doc, getDoc} from 'firebase/firestore';
import {
  AlertCircle,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  MessageSquareLock,
  Navigation,
  Package,
  Phone,
  Radio,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {db} from '../firebase';
import {
  DriverSchedule,
  RideRecord,
  RideStatus,
  RideZone,
  SOLE_DRIVER_EMAIL,
  UserProfile,
  ZONE_PRESETS,
} from '../types';
import {EncryptedChatPanel} from './EncryptedChatPanel';

interface DriverMessengerPortalProps {
  currentUserId: string;
  currentUserName: string;
  currentUserEmail: string;
  allRides: RideRecord[];
  schedules: DriverSchedule[];
  isSharingGps: boolean;
  onToggleGpsBroadcast: () => void;
  onAcceptRide: (ride: RideRecord) => Promise<void>;
  onUpdateRideStatus: (ride: RideRecord, nextStatus: RideStatus) => Promise<void>;
  onPublishSchedule: (input: {
    zone: RideZone | 'all';
    dateStr: string;
    startTime: string;
    endTime: string;
    seatsAvailable: number;
    isRecurring: boolean;
    notes: string;
  }) => Promise<void>;
  onDeleteSchedule: (scheduleId: string) => Promise<void>;
  onOpenOnMap: (rideId: string) => void;
  onOpenRefundModal: (ride: RideRecord) => void;
  onSendChatSignal: (rideId: string, expiresAtMs: number) => void;
  onNotify: (title: string, body: string) => void;
}

type RideFilter = 'all' | 'requested' | 'active' | 'completed';

const NEXT_STATUS_MAP: Record<string, RideStatus | null> = {
  accepted: 'en_route',
  en_route: 'arrived',
  arrived: 'in_progress',
  in_progress: 'completed',
};

const NEXT_STATUS_LABEL: Record<string, string> = {
  accepted: 'Start En Route GPS',
  en_route: 'Mark Arrived at Pickup',
  arrived: 'Start Trip',
  in_progress: 'Complete Trip',
};

const DRIVER_QUICK_REPLIES = [
  'On my way now — Rio Rides shuttle',
  'Pulling up to your pickup address',
  "I'm outside — ready when you are",
  'Running about 5 minutes behind',
];

export const DriverMessengerPortal: React.FC<DriverMessengerPortalProps> = ({
  currentUserId,
  currentUserName,
  currentUserEmail,
  allRides,
  schedules,
  isSharingGps,
  onToggleGpsBroadcast,
  onAcceptRide,
  onUpdateRideStatus,
  onPublishSchedule,
  onDeleteSchedule,
  onOpenOnMap,
  onOpenRefundModal,
  onSendChatSignal,
  onNotify,
}) => {
  const [section, setSection] = useState<'dispatch' | 'shifts'>('dispatch');
  const [filter, setFilter] = useState<RideFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRideId, setSelectedRideId] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'pickup' | 'dropoff' | null>(null);
  const [passengerProfiles, setPassengerProfiles] = useState<Record<string, UserProfile>>({});

  // Shift publisher state
  const [zone, setZone] = useState<RideZone | 'all'>('all');
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('07:30');
  const [endTime, setEndTime] = useState('17:30');
  const [seatsAvailable, setSeatsAvailable] = useState(4);
  const [isRecurring, setIsRecurring] = useState(true);
  const [notes, setNotes] = useState('Rio Grande Estates & Veguita corridor shuttle');
  const [publishing, setPublishing] = useState(false);

  const counts = useMemo(() => {
    const requested = allRides.filter((r) => r.status === 'requested').length;
    const active = allRides.filter((r) =>
      ['accepted', 'en_route', 'arrived', 'in_progress'].includes(r.status)
    ).length;
    const completed = allRides.filter((r) => r.status === 'completed').length;
    const tipsTotal = allRides
      .filter((r) => r.status !== 'cancelled')
      .reduce((sum, r) => sum + (r.tipAmount || 0), 0);
    const fareTotal = allRides
      .filter((r) => r.status !== 'cancelled')
      .reduce((sum, r) => sum + (r.totalFare || 0), 0);
    return {
      all: allRides.length,
      requested,
      active,
      completed,
      tipsTotal,
      fareTotal,
    };
  }, [allRides]);

  const filteredRides = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRides.filter((r) => {
      if (filter === 'requested' && r.status !== 'requested') return false;
      if (
        filter === 'active' &&
        !['accepted', 'en_route', 'arrived', 'in_progress'].includes(r.status)
      ) {
        return false;
      }
      if (filter === 'completed' && r.status !== 'completed') return false;

      if (!q) return true;
      return (
        r.riderName.toLowerCase().includes(q) ||
        r.pickupAddress.toLowerCase().includes(q) ||
        r.dropoffAddress.toLowerCase().includes(q) ||
        (r.scheduledFor || '').toLowerCase().includes(q) ||
        r.zone.toLowerCase().includes(q)
      );
    });
  }, [allRides, filter, searchQuery]);

  // Keep selected ride synced cleanly
  useEffect(() => {
    if (selectedRideId && allRides.some((r) => r.rideId === selectedRideId)) {
      return;
    }
    const priority =
      allRides.find((r) => ['accepted', 'en_route', 'arrived', 'in_progress'].includes(r.status)) ||
      allRides.find((r) => r.status === 'requested') ||
      allRides[0] ||
      null;
    setSelectedRideId(priority ? priority.rideId : null);
  }, [allRides, selectedRideId]);

  const selectedRide = useMemo(
    () => allRides.find((r) => r.rideId === selectedRideId) || filteredRides[0] || null,
    [allRides, filteredRides, selectedRideId]
  );

  // Fetch selected passenger's verified cell phone & profile avatar (sole driver admin privilege)
  useEffect(() => {
    const riderUid = selectedRide?.riderId;
    if (!riderUid || passengerProfiles[riderUid]) return;
    let cancelled = false;
    getDoc(doc(db, 'users', riderUid))
      .then((snap) => {
        if (!cancelled && snap.exists()) {
          const data = snap.data() as UserProfile;
          setPassengerProfiles((prev) => ({...prev, [riderUid]: data}));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedRide?.riderId, passengerProfiles]);

  const selectedPassengerProfile = selectedRide
    ? passengerProfiles[selectedRide.riderId] || null
    : null;
  const selectedPassengerAvatar =
    selectedPassengerProfile?.photoURL || selectedRide?.riderPhotoUrl || '';

  const handleCopyAddress = (text: string, field: 'pickup' | 'dropoff') => {
    navigator.clipboard?.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1800);
  };

  const handlePublishShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishing(true);
    try {
      await onPublishSchedule({
        zone,
        dateStr,
        startTime,
        endTime,
        seatsAvailable,
        isRecurring,
        notes,
      });
    } finally {
      setPublishing(false);
    }
  };

  const formatCreatedTime = (createdAt: unknown) => {
    if (!createdAt || typeof createdAt !== 'object') return '';
    const ts = createdAt as {toDate?: () => Date; seconds?: number};
    const dateObj =
      typeof ts.toDate === 'function'
        ? ts.toDate()
        : typeof ts.seconds === 'number'
          ? new Date(ts.seconds * 1000)
          : null;
    if (!dateObj || Number.isNaN(dateObj.getTime())) return '';
    return dateObj.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-5">
      {/* Top Sole Driver Command Header */}
      <div className="bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#0D7377]">
            Sole Driver Command · {currentUserEmail || SOLE_DRIVER_EMAIL}
          </div>
          <h2 className="text-xl font-bold text-zinc-900 mt-0.5">
            Driver Dispatch &amp; Encrypted Passenger Messenger
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-zinc-600">
            <span>{counts.requested} pending</span>
            <span aria-hidden="true">·</span>
            <span>{counts.active} active</span>
            <span aria-hidden="true">·</span>
            <span>{counts.completed} completed</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#0D7377] font-semibold">
              ${counts.fareTotal.toFixed(2)} booked (incl. ${counts.tipsTotal.toFixed(2)} tips)
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleGpsBroadcast}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
              isSharingGps
                ? 'bg-[#0D7377] text-white border-[#0D7377]'
                : 'bg-[#FAF9F6] text-zinc-800 border-[#E5E0D8] hover:bg-[#F3F1EC]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>{isSharingGps ? 'Live GPS Broadcasting' : 'Broadcast Live GPS'}</span>
          </button>

          <div className="inline-flex p-1 rounded-xl bg-[#F3F1EC] border border-[#E5E0D8]">
            <button
              type="button"
              onClick={() => setSection('dispatch')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                section === 'dispatch'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Trips &amp; Messenger
            </button>
            <button
              type="button"
              onClick={() => setSection('shifts')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                section === 'shifts'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              My Shift Windows ({schedules.length})
            </button>
          </div>
        </div>
      </div>

      {section === 'dispatch' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Pane: Passenger Queue (Name, Time, Addresses) */}
          <div className="lg:col-span-5 bg-white border border-[#E5E0D8] rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-[#E5E0D8] bg-[#FAF9F6] space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search passenger name, address, or time..."
                  className="w-full rounded-xl border border-[#E5E0D8] bg-white pl-9 pr-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-[#0D7377]"
                />
              </div>

              <div className="grid grid-cols-4 gap-1 bg-white p-1 rounded-xl border border-[#E5E0D8]">
                {[
                  {id: 'all' as RideFilter, label: `All (${counts.all})`},
                  {id: 'requested' as RideFilter, label: `New (${counts.requested})`},
                  {id: 'active' as RideFilter, label: `Active (${counts.active})`},
                  {id: 'completed' as RideFilter, label: `Done (${counts.completed})`},
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`py-1.5 px-1 rounded-lg text-[11px] font-semibold font-mono tabular-nums transition-colors ${
                      filter === tab.id
                        ? 'bg-[#0D7377] text-white'
                        : 'text-zinc-600 hover:bg-[#FAF9F6]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-[#E5E0D8] max-h-[640px] overflow-y-auto">
              {filteredRides.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500">
                  No passenger trips match this filter yet.
                </div>
              ) : (
                filteredRides.map((ride) => {
                  const isSelected = selectedRide?.rideId === ride.rideId;
                  const bookedAt = formatCreatedTime(ride.createdAt);
                  return (
                    <button
                      key={ride.rideId}
                      type="button"
                      onClick={() => setSelectedRideId(ride.rideId)}
                      className={`w-full text-left p-4 transition-colors space-y-2 ${
                        isSelected ? 'bg-[#0D7377]/5' : 'hover:bg-[#FAF9F6]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-full overflow-hidden bg-[#0D7377]/10 border border-[#E5E0D8] flex items-center justify-center shrink-0">
                            {ride.riderPhotoUrl ? (
                              <img
                                src={ride.riderPhotoUrl}
                                alt={ride.riderName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-xs font-bold text-[#0D7377]">
                                {ride.riderName.slice(0, 1).toUpperCase()}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-zinc-900 flex items-center gap-1.5">
                              <span className="truncate">{ride.riderName}</span>
                              {ride.serviceType === 'delivery' && (
                                <Package className="w-3.5 h-3.5 text-[#C25E28] shrink-0" />
                              )}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-[#0D7377]">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{ride.scheduledFor || 'Immediate Pickup'}</span>
                              {bookedAt && (
                                <span className="text-zinc-400 font-normal shrink-0">· {bookedAt}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-xs font-bold font-mono tabular-nums text-zinc-900">
                            ${ride.totalFare.toFixed(2)}
                          </div>
                          <div
                            className={`text-[11px] font-semibold uppercase tracking-wide mt-0.5 ${
                              ride.status === 'requested'
                                ? 'text-[#C25E28]'
                                : ride.status === 'completed'
                                  ? 'text-zinc-500'
                                  : 'text-[#0D7377]'
                            }`}
                          >
                            {ride.status.replace('_', ' ')}
                          </div>
                          {ride.refundStatus && ride.refundStatus !== 'none' && (
                            <div className="text-[10px] font-semibold text-[#C25E28] mt-0.5">
                              {ride.refundStatus === 'requested'
                                ? 'Refund Requested'
                                : ride.refundStatus === 'refunded'
                                  ? `Refunded $${(ride.refundAmount || 0).toFixed(2)}`
                                  : ride.refundStatus === 'partial_refunded'
                                    ? `Partial $${(ride.refundAmount || 0).toFixed(2)}`
                                    : 'Refund Declined'}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1 text-xs text-zinc-600">
                        <div className="flex items-start gap-1.5">
                          <span className="font-semibold text-[#0D7377] shrink-0">PU:</span>
                          <span className="line-clamp-1">{ride.pickupAddress}</span>
                        </div>
                        <div className="flex items-start gap-1.5">
                          <span className="font-semibold text-[#C25E28] shrink-0">DO:</span>
                          <span className="line-clamp-1">{ride.dropoffAddress}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-500 pt-0.5">
                        <span>
                          {ZONE_PRESETS[ride.zone].shortLabel} · {ride.passengers} pax · Tip $
                          {ride.tipAmount.toFixed(2)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#0D7377] font-sans font-medium">
                          <MessageSquareLock className="w-3 h-3" />
                          <span>Message</span>
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Selected Passenger Manifest + Direct Encrypted Messenger */}
          <div className="lg:col-span-7 space-y-5">
            {selectedRide ? (
              <>
                <div className="bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#E5E0D8]">
                    <div className="flex items-start gap-3">
                      <div className="w-12 h-12 rounded-2xl overflow-hidden bg-[#0D7377]/10 border border-[#E5E0D8] flex items-center justify-center shrink-0">
                        {selectedPassengerAvatar ? (
                          <img
                            src={selectedPassengerAvatar}
                            alt={selectedRide.riderName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-base font-bold text-[#0D7377]">
                            {selectedRide.riderName.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div>
                        <div className="text-xs font-mono text-zinc-500">
                          {selectedRide.rideId} ·{' '}
                          {selectedRide.serviceType === 'delivery'
                            ? 'Courier Delivery'
                            : 'Passenger Ride'}
                        </div>
                        <h3 className="text-xl font-bold text-zinc-900 mt-0.5">
                          {selectedRide.riderName}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-600">
                          <span className="inline-flex items-center gap-1 font-semibold text-[#0D7377]">
                            <Clock className="w-3.5 h-3.5" />
                            <span>{selectedRide.scheduledFor || 'Immediate Pickup'}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3.5 h-3.5 text-zinc-400" />
                            <span>
                              {selectedRide.passengers} passenger
                              {selectedRide.passengers > 1 ? 's' : ''}
                            </span>
                          </span>
                          {selectedPassengerProfile?.phone && (
                            <>
                              <span aria-hidden="true">·</span>
                              <a
                                href={`tel:${selectedPassengerProfile.phone}`}
                                className="inline-flex items-center gap-1 font-mono text-zinc-800 hover:text-[#0D7377]"
                              >
                                <Phone className="w-3.5 h-3.5 text-[#0D7377]" />
                                <span>{selectedPassengerProfile.phone}</span>
                                {selectedPassengerProfile.phoneVerified && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-[#0D7377]" />
                                )}
                              </a>
                            </>
                          )}
                          {selectedRide.splitEnabled && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#0D7377] font-medium">
                                Split {selectedRide.splitCount} ways
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums">
                      <div className="text-xl font-bold text-[#0D7377]">
                        ${selectedRide.totalFare.toFixed(2)}
                      </div>
                      <div className="text-xs text-zinc-600">
                        Tip ${selectedRide.tipAmount.toFixed(2)} ·{' '}
                        {selectedRide.paymentMethod.replace(/_/g, ' ')} ({selectedRide.paymentStatus})
                      </div>
                    </div>
                  </div>

                  {selectedRide.refundStatus && selectedRide.refundStatus !== 'none' && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="font-semibold flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 text-[#C25E28]" />
                          <span>
                            Refund Status: {selectedRide.refundStatus.replace('_', ' ').toUpperCase()}
                            {selectedRide.refundAmount
                              ? ` ($${selectedRide.refundAmount.toFixed(2)})`
                              : ''}
                          </span>
                        </div>
                        {selectedRide.refundReason && (
                          <div className="text-amber-900">{selectedRide.refundReason}</div>
                        )}
                      </div>
                      {selectedRide.refundReference && (
                        <span className="font-mono text-[11px] text-amber-800">
                          Ref: {selectedRide.refundReference}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Full Pickup & Dropoff Addresses with Quick Copy */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#0D7377] inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Pickup Address</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyAddress(selectedRide.pickupAddress, 'pickup')}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-900"
                        >
                          {copiedField === 'pickup' ? (
                            <Check className="w-3 h-3 text-[#0D7377]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedField === 'pickup' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <p className="text-xs text-zinc-800 leading-relaxed font-medium">
                        {selectedRide.pickupAddress}
                      </p>
                      <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                        {selectedRide.pickupLat.toFixed(4)}, {selectedRide.pickupLng.toFixed(4)}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#C25E28] inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Dropoff Address</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyAddress(selectedRide.dropoffAddress, 'dropoff')}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-900"
                        >
                          {copiedField === 'dropoff' ? (
                            <Check className="w-3 h-3 text-[#0D7377]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedField === 'dropoff' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <p className="text-xs text-zinc-800 leading-relaxed font-medium">
                        {selectedRide.dropoffAddress}
                      </p>
                      <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                        {selectedRide.dropoffLat.toFixed(4)}, {selectedRide.dropoffLng.toFixed(4)}
                      </div>
                    </div>
                  </div>

                  {/* Dispatch Action Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenOnMap(selectedRide.rideId)}
                        className="px-3.5 py-2 rounded-xl border border-[#E5E0D8] bg-[#FAF9F6] hover:bg-[#F3F1EC] text-xs font-semibold text-zinc-900 inline-flex items-center gap-1.5"
                      >
                        <Navigation className="w-3.5 h-3.5 text-[#0D7377]" />
                        <span>Show Route on Live GPS Map</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenRefundModal(selectedRide)}
                        className="px-3.5 py-2 rounded-xl border border-[#E5E0D8] bg-white hover:bg-amber-50 hover:border-amber-200 text-xs font-semibold text-[#C25E28] inline-flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {selectedRide.refundStatus === 'requested'
                            ? 'Review Refund Request'
                            : 'Refund Passenger'}
                        </span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {selectedRide.status === 'requested' && (
                        <button
                          type="button"
                          onClick={() => void onAcceptRide(selectedRide)}
                          className="px-4 py-2 rounded-xl bg-[#0D7377] hover:bg-[#09595C] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Accept Ride</span>
                        </button>
                      )}

                      {NEXT_STATUS_MAP[selectedRide.status] && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = NEXT_STATUS_MAP[selectedRide.status];
                            if (next) void onUpdateRideStatus(selectedRide, next);
                          }}
                          className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          {NEXT_STATUS_MAP[selectedRide.status] === 'completed' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Navigation className="w-3.5 h-3.5" />
                          )}
                          <span>{NEXT_STATUS_LABEL[selectedRide.status]}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Direct Encrypted Passenger Messenger */}
                <EncryptedChatPanel
                  rideId={selectedRide.rideId}
                  currentUserId={currentUserId}
                  currentUserName={currentUserName || 'Rio Rides Driver'}
                  passengerLabel={selectedRide.riderName}
                  quickReplies={DRIVER_QUICK_REPLIES}
                  tall={true}
                  onSendSignal={(expiresAtMs) => onSendChatSignal(selectedRide.rideId, expiresAtMs)}
                  onReceiveEncryptedAlert={(senderName) =>
                    onNotify(
                      'Encrypted Passenger Message',
                      `${senderName} sent a message on ride ${selectedRide.rideId.slice(-6)}.`
                    )
                  }
                />
              </>
            ) : (
              <div className="bg-white border border-[#E5E0D8] rounded-2xl p-10 text-center space-y-2 shadow-sm">
                <MessageSquareLock className="w-8 h-8 text-[#0D7377] mx-auto" />
                <h3 className="text-base font-semibold text-zinc-900">
                  Select a Passenger to View Details &amp; Message
                </h3>
                <p className="text-xs text-zinc-500 max-w-md mx-auto">
                  Incoming Veguita, Belen, and Albuquerque bookings appear on the left with full
                  pickup/dropoff addresses, times, passenger names, and direct encrypted chat.
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Driver Availability Shift Windows */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handlePublishShift}
            className="bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm space-y-4"
          >
            <h3 className="text-base font-semibold text-zinc-900">Publish Shift Window</h3>

            <div>
              <label className="text-xs font-medium text-zinc-600 block mb-1">
                Corridor Coverage
              </label>
              <select
                value={zone}
                onChange={(e) => setZone(e.target.value as RideZone | 'all')}
                className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3 py-2 text-sm text-zinc-900"
              >
                <option value="all">All Zones (Veguita, Belen &amp; ABQ)</option>
                <option value="veguita">Veguita &amp; Rio Grande Estates ($25)</option>
                <option value="belen">Belen Corridor ($55)</option>
                <option value="albuquerque">Albuquerque / Sunport ($120)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-zinc-600 block mb-1">Date</label>
                <input
                  type="date"
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3 py-2 text-xs font-mono text-zinc-900"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-600 block mb-1">Seats</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={seatsAvailable}
                  onChange={(e) => setSeatsAvailable(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3 py-2 text-xs font-mono text-zinc-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-zinc-600 block mb-1">Start</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3 py-2 text-xs font-mono text-zinc-900"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-600 block mb-1">End</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3 py-2 text-xs font-mono text-zinc-900"
                  required
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isRecurring}
                onChange={(e) => setIsRecurring(e.target.checked)}
                className="rounded border-zinc-300 text-[#0D7377]"
              />
              <span>Repeat weekly on this day</span>
            </label>

            <div>
              <label className="text-xs font-medium text-zinc-600 block mb-1">Shift Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={240}
                className="w-full rounded-xl border border-[#E5E0D8] bg-white px-3 py-2 text-xs text-zinc-900"
              />
            </div>

            <button
              type="submit"
              disabled={publishing}
              className="w-full py-2.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>{publishing ? 'Publishing...' : 'Publish Driver Schedule'}</span>
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm">
            <h3 className="text-base font-semibold text-zinc-900 mb-4">
              Posted Availability Windows
            </h3>
            {schedules.length === 0 ? (
              <p className="text-sm text-zinc-500 py-6">
                No shift windows posted yet. Publish your schedule on the left so passengers can
                reserve upcoming time slots.
              </p>
            ) : (
              <div className="divide-y divide-[#E5E0D8]">
                {schedules.map((slot) => (
                  <div
                    key={slot.scheduleId}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-zinc-900">
                        {slot.dateStr} · {slot.startTime}–{slot.endTime} ·{' '}
                        <span className="text-[#0D7377]">
                          {slot.zone === 'all'
                            ? 'Veguita, Belen & ABQ'
                            : ZONE_PRESETS[slot.zone].shortLabel}
                        </span>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-zinc-500">
                        {slot.seatsAvailable} seats · {slot.status}
                        {slot.isRecurring ? ' · Weekly recurring' : ''}
                      </div>
                      {slot.notes && <p className="text-xs text-zinc-500">{slot.notes}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void onDeleteSchedule(slot.scheduleId)}
                      className="p-2 rounded-lg border border-[#E5E0D8] text-zinc-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                      title="Delete shift window"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
