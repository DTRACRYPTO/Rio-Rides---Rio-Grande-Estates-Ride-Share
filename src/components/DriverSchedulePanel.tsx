import React, {useState} from 'react';
import {
  CalendarPlus,
  Check,
  Clock,
  Navigation,
  Radio,
  Star,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  DriverProfile,
  DriverSchedule,
  RideRecord,
  RideStatus,
  RideZone,
  ZONE_PRESETS,
} from '../types';

interface DriverSchedulePanelProps {
  isSignedIn: boolean;
  isSoleDriver?: boolean;
  currentUserId: string;
  currentUserName: string;
  drivers: DriverProfile[];
  schedules: DriverSchedule[];
  openRides: RideRecord[];
  activeDriverRides: RideRecord[];
  isSharingGps: boolean;
  onToggleGpsBroadcast: () => void;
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
  onBookScheduleSlot: (schedule: DriverSchedule) => void;
  onAcceptRide: (ride: RideRecord) => Promise<void>;
  onUpdateRideStatus: (ride: RideRecord, nextStatus: RideStatus) => Promise<void>;
  onRequireSignIn: () => Promise<void>;
}

export const DriverSchedulePanel: React.FC<DriverSchedulePanelProps> = ({
  isSignedIn,
  isSoleDriver = false,
  currentUserId,
  drivers,
  schedules,
  openRides,
  activeDriverRides,
  isSharingGps,
  onToggleGpsBroadcast,
  onPublishSchedule,
  onDeleteSchedule,
  onBookScheduleSlot,
  onAcceptRide,
  onUpdateRideStatus,
  onRequireSignIn,
}) => {
  const [viewMode, setViewMode] = useState<'rider_slots' | 'driver_console'>(
    isSoleDriver ? 'driver_console' : 'rider_slots'
  );
  const [zone, setZone] = useState<RideZone | 'all'>('all');
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('07:30');
  const [endTime, setEndTime] = useState('17:30');
  const [seatsAvailable, setSeatsAvailable] = useState(4);
  const [isRecurring, setIsRecurring] = useState(true);
  const [notes, setNotes] = useState('Rio Grande Estates & Veguita corridor shuttle');
  const [publishing, setPublishing] = useState(false);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      await onRequireSignIn();
      return;
    }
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

  const nextStatusMap: Record<string, RideStatus | null> = {
    accepted: 'en_route',
    en_route: 'arrived',
    arrived: 'in_progress',
    in_progress: 'completed',
  };

  const nextStatusLabel: Record<string, string> = {
    accepted: 'Start En Route GPS',
    en_route: 'Mark Arrived at Pickup',
    arrived: 'Start Trip',
    in_progress: 'Complete Trip',
  };

  return (
    <div className="space-y-6">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-zinc-900">
            Driver Schedules &amp; Availability
          </h2>
          <p className="text-sm text-zinc-600 mt-0.5">
            Book an upcoming shuttle window in Veguita &amp; Rio Grande Estates.
          </p>
        </div>

        {isSoleDriver ? (
          <div className="inline-flex p-1 rounded-xl bg-[#F3F1EC] border border-[#E5E0D8]">
            <button
              type="button"
              onClick={() => setViewMode('rider_slots')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'rider_slots'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Available Driver Slots
            </button>
            <button
              type="button"
              onClick={() => setViewMode('driver_console')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'driver_console'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Driver Console
            </button>
          </div>
        ) : !isSignedIn ? (
          <button
            type="button"
            onClick={() => void onRequireSignIn()}
            className="px-4 py-2 rounded-xl border border-[#E5E0D8] bg-white hover:bg-[#FAF9F6] text-xs font-semibold text-zinc-900 transition-colors"
          >
            Driver Sign In (Owner Console)
          </button>
        ) : null}
      </div>

      {viewMode === 'rider_slots' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Scheduled Driver Windows */}
          <div className="lg:col-span-2 bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm">
            <h3 className="text-base font-semibold text-zinc-900 mb-4">
              Upcoming Scheduled Shuttles
            </h3>
            {schedules.length === 0 ? (
              <div className="py-10 text-center text-sm text-zinc-500">
                No scheduled windows posted yet. Switch to Driver Console to publish one, or book an
                immediate pickup on the Booking tab.
              </div>
            ) : (
              <div className="divide-y divide-[#E5E0D8]">
                {schedules.map((slot) => (
                  <div
                    key={slot.scheduleId}
                    className="py-4 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                        <span>{slot.driverName}</span>
                        <span className="text-zinc-400">·</span>
                        <span className="text-[#0D7377]">
                          {slot.zone === 'all'
                            ? 'Veguita, Belen & ABQ'
                            : ZONE_PRESETS[slot.zone].shortLabel}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-zinc-400" />
                          {slot.dateStr} · {slot.startTime}–{slot.endTime}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{slot.seatsAvailable} seats open</span>
                        {slot.isRecurring && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Weekly Recurring</span>
                          </>
                        )}
                      </div>
                      {slot.notes && <p className="text-xs text-zinc-500">{slot.notes}</p>}
                    </div>

                    <div className="flex items-center gap-2">
                      {slot.driverId === currentUserId && (
                        <button
                          type="button"
                          onClick={() => void onDeleteSchedule(slot.scheduleId)}
                          className="p-2 rounded-lg border border-[#E5E0D8] text-zinc-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                          title="Remove slot"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={slot.status !== 'open'}
                        onClick={() => onBookScheduleSlot(slot)}
                        className="px-4 py-2 rounded-xl bg-[#0D7377] hover:bg-[#09595C] disabled:bg-zinc-200 disabled:text-zinc-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        {slot.status === 'open' ? 'Reserve Slot' : 'Booked'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Local Verified Drivers Directory */}
          <div className="bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm space-y-4">
            <h3 className="text-base font-semibold text-zinc-900">Local Valley Drivers</h3>
            <div className="space-y-4">
              {drivers.map((drv) => (
                <div
                  key={drv.driverId}
                  className="flex items-center gap-3.5 pb-4 border-b border-[#E5E0D8] last:border-b-0 last:pb-0"
                >
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#F3F1EC] shrink-0 border border-[#E5E0D8]">
                    {drv.avatarUrl ? (
                      <img
                        src={drv.avatarUrl}
                        alt={drv.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-sm font-bold text-[#0D7377]">
                        {drv.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-zinc-900 truncate">
                        {drv.name}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums font-semibold text-zinc-900">
                        <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                        {drv.ratingAvg.toFixed(1)} ({drv.ratingCount})
                      </span>
                    </div>
                    <div className="text-xs text-zinc-600 truncate">
                      {drv.vehicleModel} · {drv.vehiclePlate}
                    </div>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      {drv.isOnline ? 'On Duty · Veguita Corridor' : 'Scheduled Shifts'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Publish Driver Shift Form */}
          <form
            onSubmit={handlePublish}
            className="bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-900">
                Publish Shift Window
              </h3>
              <button
                type="button"
                onClick={onToggleGpsBroadcast}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  isSharingGps
                    ? 'bg-[#0D7377] text-white'
                    : 'bg-[#F3F1EC] text-zinc-800 hover:bg-[#E5E0D8]'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                <span>{isSharingGps ? 'Live GPS On' : 'Broadcast GPS'}</span>
              </button>
            </div>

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

          {/* Incoming Requests & Active Driver Dispatch */}
          <div className="lg:col-span-2 space-y-5">
            <div className="bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm">
              <h3 className="text-base font-semibold text-zinc-900 mb-3">
                Incoming Ride &amp; Delivery Queue
              </h3>
              {openRides.length === 0 ? (
                <p className="text-sm text-zinc-500 py-4">
                  No unassigned requests right now. New rider bookings appear here in real time.
                </p>
              ) : (
                <div className="divide-y divide-[#E5E0D8]">
                  {openRides.map((ride) => (
                    <div
                      key={ride.rideId}
                      className="py-3.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="text-sm font-semibold text-zinc-900">
                          {ride.riderName} · {ZONE_PRESETS[ride.zone].shortLabel} ({ride.passengers} pax)
                        </div>
                        <div className="text-xs text-zinc-600">
                          {ride.pickupAddress} → {ride.dropoffAddress}
                        </div>
                        <div className="text-xs font-mono tabular-nums text-zinc-500">
                          Fare ${ride.totalFare.toFixed(2)} (incl. ${ride.tipAmount.toFixed(2)} tip) ·{' '}
                          {ride.scheduledFor || 'Immediate'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onAcceptRide(ride)}
                        className="px-4 py-2 rounded-xl bg-[#0D7377] hover:bg-[#09595C] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Accept Dispatch</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {activeDriverRides.length > 0 && (
              <div className="bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm">
                <h3 className="text-base font-semibold text-zinc-900 mb-3">
                  Your Active Dispatches
                </h3>
                <div className="space-y-3">
                  {activeDriverRides.map((ride) => {
                    const nextStatus = nextStatusMap[ride.status];
                    return (
                      <div
                        key={ride.rideId}
                        className="p-4 rounded-xl bg-[#FAF9F6] border border-[#E5E0D8] flex flex-wrap items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <div className="text-sm font-semibold text-zinc-900">
                            {ride.riderName} · Status: {ride.status.replace('_', ' ')}
                          </div>
                          <div className="text-xs text-zinc-600">
                            {ride.pickupAddress} → {ride.dropoffAddress}
                          </div>
                          <div className="text-xs font-mono tabular-nums text-[#C25E28]">
                            Total ${ride.totalFare.toFixed(2)} (Tip ${ride.tipAmount.toFixed(2)})
                          </div>
                        </div>

                        {nextStatus && (
                          <button
                            type="button"
                            onClick={() => void onUpdateRideStatus(ride, nextStatus)}
                            className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            {nextStatus === 'completed' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Navigation className="w-3.5 h-3.5" />
                            )}
                            <span>{nextStatusLabel[ride.status]}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
