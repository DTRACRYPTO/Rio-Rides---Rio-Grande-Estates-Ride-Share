import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {APIProvider} from '@vis.gl/react-google-maps';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {motion, AnimatePresence} from 'motion/react';
import {
  Bell,
  BellRing,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Navigation,
  RotateCcw,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from './firebase';
import {
  CASHAPP_TAG,
  DriverProfile,
  DriverSchedule,
  DriverTelemetry,
  LOCAL_PICKUP_PRESETS,
  PAYPAL_RECIPIENT,
  PaymentMethod,
  RideRecord,
  RideStatus,
  RideZone,
  SOLE_DRIVER_EMAIL,
  STRIPE_DEPOSIT_AMOUNT,
  SplitInviteRecord,
  SplitShareRecord,
  UserProfile,
  VEGUITA_CENTER,
  ZONE_PRESETS,
  buildSplitInviteUrl,
  calculateRioFare,
  calculateSplitShare,
} from './types';
import {RioRidesLogo} from './components/RioRidesLogo';
import {OfflineIndicator, PWAInstallButton} from './components/PWAControls';
import {LiveTrackingMap} from './components/LiveTrackingMap';
import {BookingPanel} from './components/BookingPanel';
import {EncryptedChatPanel} from './components/EncryptedChatPanel';
import {DriverSchedulePanel} from './components/DriverSchedulePanel';
import {DriverMessengerPortal} from './components/DriverMessengerPortal';
import {RatingTipModal} from './components/RatingTipModal';
import {ProfileAccountModal} from './components/ProfileAccountModal';
import {RefundModal} from './components/RefundModal';
import {SplitFareCard, SplitInviteModal} from './components/SplitFarePanel';
import {SelectedLocation} from './components/PlaceSearchInput';
import {usePushNotifications} from './hooks/usePushNotifications';

const HERO_IMG_SRC = '/src/assets/images/rio_rides_hero_desert_1795819076813.jpg';
const VALLEY_IMG_SRC = '/src/assets/images/veguita_valley_card_1795819077836.jpg';
const DRIVER_MATEO_IMG = '/src/assets/images/driver_avatar_mateo_1795819077128.jpg';
const DRIVER_ELENA_IMG = '/src/assets/images/driver_avatar_elena_1795819077610.jpg';

const REFERENCE_DRIVERS: DriverProfile[] = [
  {
    driverId: 'ref_mateo_veguita',
    name: 'Mateo Chavez',
    vehicleModel: '2024 Subaru Outback AWD',
    vehiclePlate: 'NM-RIO-412',
    avatarUrl: DRIVER_MATEO_IMG,
    homeZone: 'veguita',
    ratingAvg: 4.9,
    ratingCount: 148,
    isOnline: true,
    currentLat: 34.4912,
    currentLng: -106.7485,
  },
  {
    driverId: 'ref_elena_belen',
    name: 'Elena Montoya',
    vehicleModel: '2025 Toyota RAV4 Hybrid',
    vehiclePlate: 'NM-VAL-809',
    avatarUrl: DRIVER_ELENA_IMG,
    homeZone: 'belen',
    ratingAvg: 5.0,
    ratingCount: 94,
    isOnline: true,
    currentLat: 34.5681,
    currentLng: -106.7662,
  },
];

const RIDE_STATUS_STEPS: RideStatus[] = [
  'requested',
  'accepted',
  'en_route',
  'arrived',
  'in_progress',
  'completed',
];

type ActiveSection = 'book' | 'track' | 'schedule' | 'trips';

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
  );
  const [stripeConfigured, setStripeConfigured] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [onboardingDismissedForSession, setOnboardingDismissedForSession] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveSection>('book');

  // Booking state
  const [zone, setZone] = useState<RideZone>('veguita');
  const [pickup, setPickup] = useState<SelectedLocation>(LOCAL_PICKUP_PRESETS[0]);
  const [dropoff, setDropoff] = useState<SelectedLocation>(
    ZONE_PRESETS.veguita.defaultDropoff
  );
  const [passengers, setPassengers] = useState(1);
  const [tipAmount, setTipAmount] = useState(5);
  const [selectedSchedule, setSelectedSchedule] = useState<DriverSchedule | null>(null);
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [routeMetrics, setRouteMetrics] = useState<{
    distanceMiles: number;
    durationMinutes: number;
  } | null>(null);

  // Firestore synced collections (authenticated only)
  const [myRides, setMyRides] = useState<RideRecord[]>([]);
  const [openRides, setOpenRides] = useState<RideRecord[]>([]);
  const [driverRides, setDriverRides] = useState<RideRecord[]>([]);
  const [allAdminRides, setAllAdminRides] = useState<RideRecord[]>([]);
  const [schedules, setSchedules] = useState<DriverSchedule[]>([]);
  const [drivers, setDrivers] = useState<DriverProfile[]>(REFERENCE_DRIVERS);
  const [selectedRideId, setSelectedRideId] = useState<string | null>(null);
  const [ratingRide, setRatingRide] = useState<RideRecord | null>(null);
  const [refundModalState, setRefundModalState] = useState<{
    mode: 'rider_request' | 'driver_issue';
    ride: RideRecord;
  } | null>(null);
  const [activeSplitCode, setActiveSplitCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    return code && /^[a-zA-Z0-9_\-]+$/.test(code) ? code : null;
  });

  // Real-time WebSocket GPS telemetry
  const [liveDrivers, setLiveDrivers] = useState<DriverTelemetry[]>([]);
  const [isSharingGps, setIsSharingGps] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const geoWatchIdRef = useRef<number | null>(null);

  const {permission, alerts, requestPermission, notify, dismissAlert} =
    usePushNotifications();

  // Quota exceeded listener
  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Load public runtime config (Maps key fallback + Stripe status)
  useEffect(() => {
    fetch('/api/public-config')
      .then((r) => r.json())
      .then((cfg) => {
        if (!mapsApiKey && cfg.googleMapsApiKey) {
          setMapsApiKey(cfg.googleMapsApiKey);
        }
        setStripeConfigured(Boolean(cfg.stripeConfigured));
      })
      .catch(() => {});
  }, [mapsApiKey]);

  // Firebase Auth state & user profile bootstrap
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);

      if (firebaseUser) {
        try {
          const userRef = doc(db, 'users', firebaseUser.uid);
          const snap = await getDoc(userRef);
          if (!snap.exists()) {
            await setDoc(userRef, {
              uid: firebaseUser.uid,
              displayName: firebaseUser.displayName || 'Rio Rider',
              email: firebaseUser.email || '',
              photoURL: firebaseUser.photoURL || '',
              role: 'rider',
              phoneVerified: false,
              tosAccepted: false,
              preferredPayment: 'cash_stripe_deposit',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Handled safely without blocking UI
        }
      } else {
        setUserProfile(null);
        setProfileLoaded(false);
        setShowProfileModal(false);
        setOnboardingDismissedForSession(false);
        setMyRides([]);
        setOpenRides([]);
        setDriverRides([]);
        setAllAdminRides([]);
        setSchedules([]);
        setDrivers(REFERENCE_DRIVERS);
      }
    });
    return () => unsubscribe();
  }, []);

  // Handle Stripe checkout return verification
  useEffect(() => {
    if (!authReady || !user) return;
    const params = new URLSearchParams(window.location.search);
    const stripeStatus = params.get('stripe_status');
    const sessionId = params.get('session_id');
    const rideId = params.get('ride_id');
    const splitShareUid = params.get('split_share_uid');

    if (stripeStatus === 'success' && sessionId && rideId) {
      fetch(`/api/payments/verify-session?session_id=${encodeURIComponent(sessionId)}`)
        .then((r) => r.json())
        .then(async (res) => {
          if (res.verified) {
            if (splitShareUid && splitShareUid === user.uid) {
              await updateDoc(doc(db, 'rides', rideId, 'splitShares', splitShareUid), {
                paymentStatus: 'paid',
                paymentReference: sessionId,
                updatedAt: serverTimestamp(),
              });
              void notify(
                'Split Fare Payment Confirmed',
                `Your portion for Rio Rides trip (${rideId.slice(-6)}) is paid.`
              );
            }

            const rideRef = doc(db, 'rides', rideId);
            const rideSnap = await getDoc(rideRef);
            if (rideSnap.exists()) {
              const data = rideSnap.data() as RideRecord;
              if (data.riderId === user.uid) {
                const nextPaymentStatus =
                  data.paymentMethod === 'cash_stripe_deposit' ? 'deposit_secured' : 'paid';
                await updateDoc(rideRef, {
                  paymentStatus: nextPaymentStatus,
                  paymentReference: sessionId,
                  updatedAt: serverTimestamp(),
                });
                if (!splitShareUid) {
                  void notify(
                    'Stripe Payment Confirmed',
                    `Your Rio Rides booking (${rideId.slice(-6)}) is secured.`
                  );
                }
              }
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          window.history.replaceState({}, '', window.location.pathname);
        });
    }
  }, [authReady, user, notify]);

  // Firestore real-time listeners (authenticated only)
  useEffect(() => {
    if (!authReady || !user) return;

    const riderQuery = query(
      collection(db, 'rides'),
      where('riderId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );
    const unsubRider = onSnapshot(
      riderQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as RideRecord);
        setMyRides((prev) => {
          if (prev.length > 0 && list.length > 0) {
            const latest = list[0];
            const prevMatch = prev.find((p) => p.rideId === latest.rideId);
            if (prevMatch && prevMatch.status !== latest.status) {
              void notify(
                'Rio Rides Trip Update',
                `Status changed to ${latest.status.replace('_', ' ').toUpperCase()}`
              );
            }
          }
          return list;
        });
        if (!selectedRideId && list.length > 0) {
          setSelectedRideId(list[0].rideId);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rides')
    );

    const openQuery = query(
      collection(db, 'rides'),
      where('status', '==', 'requested')
    );
    const unsubOpen = onSnapshot(
      openQuery,
      (snap) => {
        setOpenRides(snap.docs.map((d) => d.data() as RideRecord));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rides')
    );

    const drvRidesQuery = query(
      collection(db, 'rides'),
      where('driverId', '==', user.uid)
    );
    const unsubDrvRides = onSnapshot(
      drvRidesQuery,
      (snap) => {
        setDriverRides(snap.docs.map((d) => d.data() as RideRecord));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rides')
    );

    const schedQuery = query(collection(db, 'driverSchedules'));
    const unsubSched = onSnapshot(
      schedQuery,
      (snap) => {
        setSchedules(snap.docs.map((d) => d.data() as DriverSchedule));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'driverSchedules')
    );

    const drvQuery = query(collection(db, 'drivers'));
    const unsubDrv = onSnapshot(
      drvQuery,
      (snap) => {
        const fetched = snap.docs.map((d) => d.data() as DriverProfile);
        setDrivers(fetched.length > 0 ? [...fetched, ...REFERENCE_DRIVERS] : REFERENCE_DRIVERS);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'drivers')
    );

    const isSoleDriverAccount =
      Boolean(user.email) && user.email!.toLowerCase() === SOLE_DRIVER_EMAIL.toLowerCase();

    let unsubAllAdmin: (() => void) | undefined;
    if (isSoleDriverAccount) {
      const allRidesQuery = query(collection(db, 'rides'), orderBy('createdAt', 'desc'));
      unsubAllAdmin = onSnapshot(
        allRidesQuery,
        (snap) => {
          setAllAdminRides(snap.docs.map((d) => d.data() as RideRecord));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'rides')
      );
    } else {
      setAllAdminRides([]);
    }

    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          setUserProfile(data);
          setProfileLoaded(true);
          if (
            (!data.phoneVerified || !data.tosAccepted) &&
            !onboardingDismissedForSession
          ) {
            setShowProfileModal(true);
          }
        } else {
          setProfileLoaded(true);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}`)
    );

    return () => {
      unsubProfile();
      unsubRider();
      unsubOpen();
      unsubDrvRides();
      unsubSched();
      unsubDrv();
      unsubAllAdmin?.();
    };
  }, [authReady, user, onboardingDismissedForSession]);

  // Real-time WebSocket connection for GPS & instant ride signals
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'init:telemetry' && Array.isArray(payload.drivers)) {
            setLiveDrivers(payload.drivers);
          } else if (payload.type === 'driver:location' && payload.telemetry) {
            const t = payload.telemetry as DriverTelemetry;
            setLiveDrivers((prev) => {
              const filtered = prev.filter((d) => d.driverId !== t.driverId);
              return [...filtered, t];
            });
          } else if (payload.type === 'ride:event' && payload.message) {
            void notify('Rio Rides Live Dispatch', payload.message);
          } else if (payload.type === 'split:joined' && payload.riderName) {
            void notify(
              'Co-Rider Joined Split Fare',
              `${payload.riderName} claimed their $${Number(payload.amountOwed || 0).toFixed(2)} share.`
            );
          } else if (payload.type === 'refund:update' && payload.message) {
            void notify('Rio Rides Refund Update', payload.message);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onclose = () => {
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [notify]);

  const isSoleDriver = Boolean(
    user?.email && user.email.toLowerCase() === SOLE_DRIVER_EMAIL.toLowerCase()
  );

  const activeRide = useMemo(() => {
    if (selectedRideId) {
      const match =
        myRides.find((r) => r.rideId === selectedRideId) ||
        driverRides.find((r) => r.rideId === selectedRideId) ||
        allAdminRides.find((r) => r.rideId === selectedRideId);
      if (match) return match;
    }
    return (
      myRides.find((r) => r.status !== 'completed' && r.status !== 'cancelled') ||
      myRides[0] ||
      null
    );
  }, [myRides, driverRides, allAdminRides, selectedRideId]);

  const handleZoneChange = (nextZone: RideZone) => {
    setZone(nextZone);
    setDropoff(ZONE_PRESETS[nextZone].defaultDropoff);
  };

  const handleSignIn = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const handleSignOut = async () => {
    if (geoWatchIdRef.current !== null) {
      navigator.geolocation.clearWatch(geoWatchIdRef.current);
      geoWatchIdRef.current = null;
      setIsSharingGps(false);
    }
    await signOut(auth);
  };

  const handleSubmitBooking = async (payload: {
    serviceType: 'ride' | 'delivery';
    paymentMethod: PaymentMethod;
    scheduledFor: string;
    paymentReference: string;
    planType?: 'weekly' | 'monthly';
    splitEnabled: boolean;
    splitCount: number;
  }) => {
    if (!user) return;
    setSubmittingBooking(true);
    try {
      const rideId = `ride_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const fare = calculateRioFare(zone, passengers, tipAmount);
      const isDeposit = payload.paymentMethod === 'cash_stripe_deposit';
      const depositAmount = isDeposit ? STRIPE_DEPOSIT_AMOUNT : 0;

      const splitInfo = payload.splitEnabled
        ? calculateSplitShare(fare.totalFare, payload.splitCount)
        : null;
      const splitCode = payload.splitEnabled
        ? `rio_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`
        : undefined;

      const activePhotoUrl = userProfile?.photoURL || user.photoURL || '';
      const safeRiderPhotoUrl =
        activePhotoUrl &&
        activePhotoUrl.length <= 45000 &&
        (/^https:\/\/[^\s]+$/.test(activePhotoUrl) ||
          /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(activePhotoUrl))
          ? activePhotoUrl
          : '';

      const rideDoc: RideRecord = {
        rideId,
        riderId: user.uid,
        riderName: userProfile?.displayName || user.displayName || 'Rio Rider',
        ...(safeRiderPhotoUrl ? {riderPhotoUrl: safeRiderPhotoUrl} : {}),
        serviceType: payload.serviceType,
        zone,
        pickupAddress: pickup.address,
        pickupLat: pickup.lat,
        pickupLng: pickup.lng,
        dropoffAddress: dropoff.address,
        dropoffLat: dropoff.lat,
        dropoffLng: dropoff.lng,
        passengers,
        baseFare: fare.baseFare,
        extraPassengerFee: fare.extraPassengerFee,
        tipAmount: fare.tipAmount,
        totalFare: fare.totalFare,
        paymentMethod: payload.paymentMethod,
        depositAmount,
        paymentStatus: 'pending',
        ...(payload.paymentReference ? {paymentReference: payload.paymentReference} : {}),
        scheduledFor: payload.scheduledFor,
        status: 'requested',
        rated: false,
        refundStatus: 'none',
        ...(payload.splitEnabled && splitCode && splitInfo
          ? {
              splitEnabled: true,
              splitCode,
              splitCount: splitInfo.splitCount,
              perPersonShare: splitInfo.perPersonShare,
            }
          : {}),
      };

      await setDoc(doc(db, 'rides', rideId), {
        ...rideDoc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      let splitInviteUrl: string | undefined;
      if (payload.splitEnabled && splitCode && splitInfo) {
        const invitePayload: SplitInviteRecord = {
          splitCode,
          rideId,
          organizerId: user.uid,
          organizerName: user.displayName || 'Rio Rider',
          zone,
          pickupAddress: pickup.address,
          dropoffAddress: dropoff.address,
          passengers,
          splitCount: splitInfo.splitCount,
          totalFare: fare.totalFare,
          perPersonShare: splitInfo.perPersonShare,
          joinedCount: 1,
          status: 'active',
        };
        await setDoc(doc(db, 'splitInvites', splitCode), {
          ...invitePayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const organizerShareDoc: SplitShareRecord = {
          shareId: user.uid,
          rideId,
          splitCode,
          organizerId: user.uid,
          userId: user.uid,
          riderName: user.displayName || 'Rio Rider',
          amountOwed: splitInfo.organizerShare,
          paymentMethod: payload.paymentMethod,
          paymentStatus:
            (payload.paymentMethod === 'paypal' || payload.paymentMethod === 'cashapp') &&
            Boolean(payload.paymentReference)
              ? 'paid'
              : 'pending',
          ...(payload.paymentReference ? {paymentReference: payload.paymentReference} : {}),
        };
        await setDoc(doc(db, 'rides', rideId, 'splitShares', user.uid), {
          ...organizerShareDoc,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        splitInviteUrl = buildSplitInviteUrl(rideId, splitCode);
        navigator.clipboard?.writeText(splitInviteUrl);
      }

      if (selectedSchedule) {
        await updateDoc(doc(db, 'driverSchedules', selectedSchedule.scheduleId), {
          status: 'booked',
          seatsAvailable: Math.max(1, selectedSchedule.seatsAvailable - passengers),
          updatedAt: serverTimestamp(),
        });
        setSelectedSchedule(null);
      }

      setSelectedRideId(rideId);
      setActiveTab('track');

      wsRef.current?.send(
        JSON.stringify({
          type: 'ride:event',
          rideId,
          status: 'requested',
          message: `New ${ZONE_PRESETS[zone].shortLabel} ${payload.serviceType} booked by ${rideDoc.riderName}`,
        })
      );

      void notify(
        'Rio Rides Booking Created',
        splitInfo
          ? `${ZONE_PRESETS[zone].shortLabel} · Split ${splitInfo.splitCount} ways ($${splitInfo.perPersonShare.toFixed(2)} each)`
          : `${ZONE_PRESETS[zone].shortLabel} · $${fare.totalFare.toFixed(2)} (incl. $${fare.tipAmount.toFixed(2)} tip)`
      );

      // Handle Stripe Checkout for Deposit / Card / Recurring Pass
      if (
        payload.paymentMethod === 'cash_stripe_deposit' ||
        payload.paymentMethod === 'stripe_card' ||
        payload.paymentMethod === 'stripe_recurring'
      ) {
        const useSplitCardCharge =
          Boolean(splitInfo) && payload.paymentMethod === 'stripe_card';
        const res = await fetch('/api/payments/create-checkout-session', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            rideId,
            zone,
            passengers,
            tipAmount: fare.tipAmount,
            paymentType: useSplitCardCharge ? 'split_share' : payload.paymentMethod,
            planType: payload.planType || 'weekly',
            riderEmail: user.email,
            pickupAddress: pickup.address,
            dropoffAddress: dropoff.address,
            ...(useSplitCardCharge && splitInfo
              ? {
                  customAmountDollars: splitInfo.organizerShare,
                  splitShareUid: user.uid,
                }
              : {}),
          }),
        });
        const checkout = await res.json();
        if (checkout.configured && checkout.url) {
          return {stripeUrl: checkout.url as string, splitInviteUrl};
        }
        return {
          splitInviteUrl,
          stripeNotice:
            checkout.message ||
            'Ride saved. Configure STRIPE_SECRET_KEY in Settings -> Secrets for live Stripe Checkout redirection.',
        };
      }

      return {splitInviteUrl};
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'rides');
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handlePublishSchedule = async (input: {
    zone: RideZone | 'all';
    dateStr: string;
    startTime: string;
    endTime: string;
    seatsAvailable: number;
    isRecurring: boolean;
    notes: string;
  }) => {
    if (!user) return;
    const scheduleId = `sched_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      // Ensure driver directory profile exists
      await setDoc(
        doc(db, 'drivers', user.uid),
        {
          driverId: user.uid,
          name: user.displayName || 'Rio Driver',
          vehicleModel: 'Valley Shuttle SUV',
          vehiclePlate: 'NM-RIO-1',
          homeZone: input.zone === 'all' ? 'veguita' : input.zone,
          ratingAvg: 5.0,
          ratingCount: 1,
          isOnline: true,
          currentLat: VEGUITA_CENTER.lat,
          currentLng: VEGUITA_CENTER.lng,
          updatedAt: serverTimestamp(),
        },
        {merge: true}
      );

      await setDoc(doc(db, 'driverSchedules', scheduleId), {
        scheduleId,
        driverId: user.uid,
        driverName: user.displayName || 'Rio Driver',
        zone: input.zone,
        dateStr: input.dateStr,
        startTime: input.startTime,
        endTime: input.endTime,
        seatsAvailable: input.seatsAvailable,
        isRecurring: input.isRecurring,
        status: 'open',
        notes: input.notes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      void notify('Shift Schedule Published', `${input.dateStr} · ${input.startTime}–${input.endTime}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'driverSchedules');
    }
  };

  const handleDeleteSchedule = async (scheduleId: string) => {
    try {
      await deleteDoc(doc(db, 'driverSchedules', scheduleId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `driverSchedules/${scheduleId}`);
    }
  };

  const handleAcceptRide = async (ride: RideRecord) => {
    if (!user) return;
    try {
      const startLat = ride.pickupLat - 0.008;
      const startLng = ride.pickupLng - 0.008;
      await updateDoc(doc(db, 'rides', ride.rideId), {
        driverId: user.uid,
        driverName: user.displayName || 'Rio Driver',
        driverLat: startLat,
        driverLng: startLng,
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
      setSelectedRideId(ride.rideId);
      wsRef.current?.send(
        JSON.stringify({
          type: 'driver:location',
          driverId: user.uid,
          driverName: user.displayName || 'Rio Driver',
          lat: startLat,
          lng: startLng,
          speedMph: 35,
          rideId: ride.rideId,
        })
      );
      wsRef.current?.send(
        JSON.stringify({
          type: 'ride:event',
          rideId: ride.rideId,
          status: 'accepted',
          message: `${user.displayName || 'Driver'} accepted your Rio Rides dispatch`,
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rides/${ride.rideId}`);
    }
  };

  const handleUpdateRideStatus = async (ride: RideRecord, nextStatus: RideStatus) => {
    if (!user) return;
    try {
      // Advance GPS coordinate logically along trip lifecycle
      let nextLat = ride.driverLat ?? ride.pickupLat;
      let nextLng = ride.driverLng ?? ride.pickupLng;
      if (nextStatus === 'en_route') {
        nextLat = (ride.pickupLat + (ride.driverLat ?? ride.pickupLat - 0.01)) / 2;
        nextLng = (ride.pickupLng + (ride.driverLng ?? ride.pickupLng - 0.01)) / 2;
      } else if (nextStatus === 'arrived') {
        nextLat = ride.pickupLat;
        nextLng = ride.pickupLng;
      } else if (nextStatus === 'in_progress') {
        nextLat = (ride.pickupLat + ride.dropoffLat) / 2;
        nextLng = (ride.pickupLng + ride.dropoffLng) / 2;
      } else if (nextStatus === 'completed') {
        nextLat = ride.dropoffLat;
        nextLng = ride.dropoffLng;
      }

      await updateDoc(doc(db, 'rides', ride.rideId), {
        status: nextStatus,
        driverLat: nextLat,
        driverLng: nextLng,
        paymentStatus: nextStatus === 'completed' ? 'paid' : ride.paymentStatus,
        updatedAt: serverTimestamp(),
      });

      wsRef.current?.send(
        JSON.stringify({
          type: 'driver:location',
          driverId: user.uid,
          driverName: user.displayName || 'Rio Driver',
          lat: nextLat,
          lng: nextLng,
          speedMph: nextStatus === 'completed' || nextStatus === 'arrived' ? 0 : 45,
          rideId: ride.rideId,
        })
      );
      wsRef.current?.send(
        JSON.stringify({
          type: 'ride:event',
          rideId: ride.rideId,
          status: nextStatus,
          message: `Trip is now ${nextStatus.replace('_', ' ')}`,
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rides/${ride.rideId}`);
    }
  };

  const handleToggleGpsBroadcast = useCallback(() => {
    if (!user) {
      void handleSignIn();
      return;
    }

    if (isSharingGps) {
      if (geoWatchIdRef.current !== null) {
        navigator.geolocation.clearWatch(geoWatchIdRef.current);
        geoWatchIdRef.current = null;
      }
      setIsSharingGps(false);
      return;
    }

    if (!navigator.geolocation) return;
    setIsSharingGps(true);
    geoWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        wsRef.current?.send(
          JSON.stringify({
            type: 'driver:location',
            driverId: user.uid,
            driverName: user.displayName || 'Rio Driver',
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            heading: pos.coords.heading || 0,
            speedMph: pos.coords.speed ? pos.coords.speed * 2.23694 : 0,
            rideId: activeRide?.rideId,
          })
        );
      },
      () => {
        setIsSharingGps(false);
      },
      {enableHighAccuracy: true, maximumAge: 3000}
    );
  }, [user, isSharingGps, activeRide?.rideId]);

  const handleSubmitRating = async (payload: {
    stars: number;
    tags: string[];
    comment: string;
    extraTipAmount: number;
  }) => {
    if (!user || !ratingRide) return;
    const ratingId = `rat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const driverId = ratingRide.driverId || 'ref_mateo_veguita';
    try {
      await setDoc(doc(db, 'ratings', ratingId), {
        ratingId,
        rideId: ratingRide.rideId,
        riderId: user.uid,
        driverId,
        stars: payload.stars,
        tags: payload.tags,
        comment: payload.comment,
        extraTipAmount: payload.extraTipAmount,
        createdAt: serverTimestamp(),
      });

      const updatedTip = Math.round((ratingRide.tipAmount + payload.extraTipAmount) * 100) / 100;
      const updatedTotal =
        Math.round((ratingRide.baseFare + ratingRide.extraPassengerFee + updatedTip) * 100) / 100;

      await updateDoc(doc(db, 'rides', ratingRide.rideId), {
        rated: true,
        tipAmount: updatedTip,
        totalFare: updatedTotal,
        updatedAt: serverTimestamp(),
      });

      const driverDocRef = doc(db, 'drivers', driverId);
      const driverSnap = await getDoc(driverDocRef);
      if (driverSnap.exists()) {
        const drv = driverSnap.data() as DriverProfile;
        const nextCount = drv.ratingCount + 1;
        const nextAvg = Math.round(((drv.ratingAvg * drv.ratingCount + payload.stars) / nextCount) * 10) / 10;
        await updateDoc(driverDocRef, {
          ratingAvg: nextAvg,
          ratingCount: nextCount,
          updatedAt: serverTimestamp(),
        });
      }

      void notify(
        'Driver Rating Saved',
        `Thank you for rating ${payload.stars} stars${
          payload.extraTipAmount > 0 ? ` and adding a $${payload.extraTipAmount} tip!` : '!'
        }`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'ratings');
    }
  };

  const handleSubmitRiderRefundRequest = async (ride: RideRecord, reason: string) => {
    if (!user) return;
    const refundId = `ref_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      await updateDoc(doc(db, 'rides', ride.rideId), {
        refundStatus: 'requested',
        refundReason: reason,
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'refunds', refundId), {
        refundId,
        rideId: ride.rideId,
        riderId: user.uid,
        riderName: userProfile?.displayName || user.displayName || ride.riderName,
        amountRequested: ride.totalFare,
        amountRefunded: 0,
        paymentMethod: ride.paymentMethod,
        reason,
        status: 'requested',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      wsRef.current?.send(
        JSON.stringify({
          type: 'refund:update',
          rideId: ride.rideId,
          status: 'requested',
          amountRefunded: 0,
          message: `Refund requested by ${ride.riderName}: ${reason.slice(0, 80)}`,
        })
      );
      void notify(
        'Refund Request Submitted',
        'Your Rio Rides driver will review your issue and issue your refund.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rides/${ride.rideId}`);
    }
  };

  const handleSubmitDriverRefund = async (
    ride: RideRecord,
    payload: {
      decision: 'refunded' | 'partial_refunded' | 'declined';
      amountDollars: number;
      reason: string;
      manualReference?: string;
    }
  ) => {
    if (!user) return;
    let refundReference = payload.manualReference || '';
    let finalAmount = payload.decision === 'declined' ? 0 : payload.amountDollars;

    if (payload.decision !== 'declined') {
      const token = await user.getIdToken();
      const resp = await fetch('/api/payments/refund', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          rideId: ride.rideId,
          amountDollars: payload.amountDollars,
          paymentMethod: ride.paymentMethod,
          paymentReference: ride.paymentReference || '',
          reason: payload.reason,
        }),
      });
      const result = await resp.json();
      if (!resp.ok || !result.ok) {
        throw new Error(result.error || 'Refund API request failed.');
      }
      if (!refundReference && result.refundReference) {
        refundReference = String(result.refundReference);
      }
      if (typeof result.amountRefunded === 'number') {
        finalAmount = result.amountRefunded;
      }
    }

    const refundedAtIso = new Date().toISOString();
    const auditId = `ref_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    await updateDoc(doc(db, 'rides', ride.rideId), {
      refundStatus: payload.decision,
      refundAmount: finalAmount,
      refundReason: payload.reason,
      ...(refundReference ? {refundReference} : {}),
      refundedAt: refundedAtIso,
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'refunds', auditId), {
      refundId: auditId,
      rideId: ride.rideId,
      riderId: ride.riderId,
      riderName: ride.riderName,
      amountRequested: ride.totalFare,
      amountRefunded: finalAmount,
      paymentMethod: ride.paymentMethod,
      reason: payload.reason,
      status: payload.decision,
      ...(refundReference ? {refundReference} : {}),
      processedBy: user.email || SOLE_DRIVER_EMAIL,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const summaryMsg =
      payload.decision === 'declined'
        ? `Refund request reviewed for ${ride.rideId.slice(-6)}: ${payload.reason}`
        : `$${finalAmount.toFixed(2)} refund issued to ${ride.riderName} (${payload.decision.replace('_', ' ')})`;

    wsRef.current?.send(
      JSON.stringify({
        type: 'refund:update',
        rideId: ride.rideId,
        status: payload.decision,
        amountRefunded: finalAmount,
        message: summaryMsg,
      })
    );
    void notify('Passenger Refund Processed', summaryMsg);
  };

  const isOnboardingComplete = Boolean(
    userProfile?.phoneVerified && userProfile?.tosAccepted
  );
  const headerAvatarUrl = userProfile?.photoURL || user?.photoURL || '';
  const headerDisplayName = userProfile?.displayName || user?.displayName || 'Account';

  const activeMapPickup = activeRide
    ? {address: activeRide.pickupAddress, lat: activeRide.pickupLat, lng: activeRide.pickupLng}
    : pickup;
  const activeMapDropoff = activeRide
    ? {address: activeRide.dropoffAddress, lat: activeRide.dropoffLat, lng: activeRide.dropoffLng}
    : dropoff;

  const content = (
    <div className="min-h-screen bg-[#FAF9F6] text-zinc-900 pb-20 md:pb-8">
      {/* Required Google Maps Platform Demo Quota Warning Banner */}
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#E5E0D8]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark + Bus Logo */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('book');
            }}
            className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-zinc-900 whitespace-nowrap shrink-0"
          >
            <RioRidesLogo className="w-8 h-8" />
            <span>Rio Rides</span>
          </a>

          {/* Zone 2: 4 Single-line Nav Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600">
            {[
              {id: 'book' as const, label: 'Book Ride'},
              {id: 'track' as const, label: 'Live Tracking'},
              {id: 'schedule' as const, label: isSoleDriver ? 'Driver UI' : 'Driver Schedule'},
              {id: 'trips' as const, label: 'My Trips'},
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  activeTab === item.id
                    ? 'text-zinc-900 border-[#0D7377] font-semibold'
                    : 'border-transparent hover:text-zinc-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single Primary Account Area */}
          <div className="shrink-0">
            {user ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowProfileModal(true)}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-[#E5E0D8] bg-[#FAF9F6] hover:bg-[#F3F1EC] text-xs font-semibold text-zinc-900 transition-colors whitespace-nowrap shrink-0"
                  title="Edit profile photo, verify cell phone & view Terms"
                >
                  <span className="w-6 h-6 rounded-full overflow-hidden bg-[#0D7377]/15 flex items-center justify-center shrink-0">
                    {headerAvatarUrl ? (
                      <img
                        src={headerAvatarUrl}
                        alt={headerDisplayName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[11px] font-bold text-[#0D7377]">
                        {headerDisplayName.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                  </span>
                  <span className="max-w-[110px] truncate">{headerDisplayName}</span>
                  {profileLoaded && !isOnboardingComplete && (
                    <span
                      className="w-2 h-2 rounded-full bg-[#C25E28] shrink-0"
                      title="Cell phone verification & ToS required"
                    />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="p-2 rounded-xl border border-[#E5E0D8] bg-white hover:bg-[#F3F1EC] text-zinc-500 hover:text-zinc-900 transition-colors"
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0D7377] hover:bg-[#09595C] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Live Push Notification Toast Stack */}
      <AnimatePresence>
        {alerts.length > 0 && (
          <div className="fixed top-16 right-4 z-40 space-y-2 max-w-xs w-full pointer-events-none">
            {alerts.slice(0, 2).map((alert) => (
              <motion.div
                key={alert.id}
                initial={{opacity: 0, y: -10}}
                animate={{opacity: 1, y: 0}}
                exit={{opacity: 0, y: -10}}
                transition={{duration: 0.2}}
                className="pointer-events-auto bg-zinc-900 text-white rounded-xl p-3.5 shadow-lg border border-zinc-800 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <BellRing className="w-4 h-4 text-[#C25E28] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-semibold">{alert.title}</div>
                    <div className="text-xs text-zinc-300 mt-0.5">{alert.body}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => dismissAlert(alert.id)}
                  className="text-zinc-400 hover:text-white"
                  aria-label="Dismiss alert"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            ))}
          </div>
        )}
      </AnimatePresence>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-8">
        {/* Hero Split Section (Displayed on Book tab for immediate desktop & mobile presence) */}
        {activeTab === 'book' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-7 bg-white border border-[#E5E0D8] rounded-2xl p-6 md:p-8 flex flex-col justify-between shadow-sm">
              <div>
                <div className="text-xs font-medium text-[#0D7377] tracking-wide">
                  Veguita, NM · Rio Grande Estates · Belen · Albuquerque
                </div>
                <h1 className="mt-2 text-3xl md:text-4xl font-bold tracking-tight text-zinc-900 [text-wrap:balance]">
                  Reliable Valley Shuttles &amp; Deliveries from Rio Grande Estates
                </h1>
                <p className="mt-3 text-sm md:text-base text-zinc-600 max-w-2xl leading-relaxed">
                  Transparent flat-rate rides across Veguita, Belen, and Albuquerque with live GPS
                  tracking, scheduled driver shifts, driver tipping, and AES-encrypted expiring
                  trip messages.
                </p>

                {/* Exact Rate Strip (Unboxed typographic discipline) */}
                <div className="mt-6 grid grid-cols-3 gap-4 py-4 border-y border-[#E5E0D8]">
                  <div>
                    <div className="text-xs text-zinc-500">Veguita Local</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-zinc-900 mt-0.5">
                      $25 <span className="text-xs font-normal text-zinc-500">+ $5/extra</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500">To Belen</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-zinc-900 mt-0.5">
                      $55 <span className="text-xs font-normal text-zinc-500">+ $5/extra</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500">To Albuquerque</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-zinc-900 mt-0.5">
                      $120 <span className="text-xs font-normal text-zinc-500">+ $5/extra</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <PWAInstallButton />
                <button
                  type="button"
                  onClick={() => {
                    void requestPermission().then((perm) => {
                      if (perm === 'granted') {
                        void notify(
                          'Push Notifications Active',
                          'You will receive live arrival, dispatch, and encrypted message alerts.'
                        );
                      }
                    });
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#E5E0D8] bg-[#FAF9F6] hover:bg-[#F3F1EC] px-4 py-2 text-xs font-medium text-zinc-800 transition-colors min-h-[40px]"
                >
                  <Bell className="w-4 h-4 text-[#C25E28]" />
                  <span>
                    {permission === 'granted' ? 'Push Alerts Enabled' : 'Enable Push Alerts'}
                  </span>
                </button>
                {isSoleDriver && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('schedule')}
                    className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 px-4 py-2 text-xs font-semibold text-white transition-colors min-h-[40px]"
                  >
                    <Car className="w-4 h-4 text-[#C25E28]" />
                    <span>Open Driver UI &amp; Messenger</span>
                  </button>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-[#E5E0D8] min-h-[240px] bg-gradient-to-br from-[#0D7377] to-zinc-900 shadow-sm">
              <img
                src={HERO_IMG_SRC}
                alt="Rio Rides shuttle SUV driving near Veguita and the Manzano Mountains in New Mexico"
                referrerPolicy="no-referrer"
                className="w-full h-full lg:h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex flex-col justify-end p-5 text-white">
                <div className="text-xs font-mono tabular-nums text-white/80">
                  PayPal · Cash App $Safeth · Cash + Stripe Deposit
                </div>
                <div className="text-base font-semibold mt-0.5">
                  Serving Rio Grande Estates &amp; NM-304 Daily
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Primary Workspace Grid: Booking + Live GPS Map */}
        {activeTab === 'book' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5">
              <BookingPanel
                zone={zone}
                onZoneChange={handleZoneChange}
                pickup={pickup}
                onPickupChange={setPickup}
                dropoff={dropoff}
                onDropoffChange={setDropoff}
                passengers={passengers}
                onPassengersChange={setPassengers}
                tipAmount={tipAmount}
                onTipChange={setTipAmount}
                selectedSchedule={selectedSchedule}
                onClearSchedule={() => setSelectedSchedule(null)}
                isSignedIn={Boolean(user)}
                isOnboardingComplete={isOnboardingComplete}
                onOpenOnboarding={() => setShowProfileModal(true)}
                onRequireSignIn={handleSignIn}
                onSubmitBooking={handleSubmitBooking}
                submitting={submittingBooking}
                stripeConfigured={stripeConfigured}
              />
            </div>

            <div className="lg:col-span-7 space-y-6">
              <LiveTrackingMap
                pickup={pickup}
                dropoff={dropoff}
                activeRide={activeRide}
                liveDrivers={liveDrivers}
                onRouteComputed={setRouteMetrics}
                hasMapsApiKey={Boolean(mapsApiKey)}
              />

              {/* Valley Corridor Card */}
              <div className="bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                <div className="sm:col-span-4 aspect-[4/3] rounded-xl overflow-hidden bg-[#F3F1EC] border border-[#E5E0D8]">
                  <img
                    src={VALLEY_IMG_SRC}
                    alt="Veguita and Rio Grande Estates valley road looking toward the Manzano Mountains"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="sm:col-span-8 space-y-2">
                  <div className="text-xs font-medium text-[#0D7377]">
                    Corridor Coverage &amp; Route Estimate
                  </div>
                  <h3 className="text-base font-bold text-zinc-900">
                    {routeMetrics
                      ? `${routeMetrics.distanceMiles.toFixed(1)} miles · Estimated ${routeMetrics.durationMinutes} min trip`
                      : 'Door-to-door pickup anywhere in Rio Grande Estates'}
                  </h3>
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    Whether you need a local Veguita run ($25), a Belen Rail Runner transfer ($55),
                    or a direct Albuquerque Sunport trip ($120), every additional rider is just $5.
                    Cash rides are secured with a $10 Stripe deposit.
                  </p>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Live Tracking + Encrypted Expiring Messages Workspace */}
        {activeTab === 'track' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-5">
              <LiveTrackingMap
                pickup={activeMapPickup}
                dropoff={activeMapDropoff}
                activeRide={activeRide}
                liveDrivers={liveDrivers}
                hasMapsApiKey={Boolean(mapsApiKey)}
              />

              {activeRide && (
                <div className="bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs text-zinc-500 font-mono">
                        {activeRide.rideId} · {activeRide.scheduledFor || 'Immediate'}
                      </div>
                      <h3 className="text-base font-bold text-zinc-900 mt-0.5">
                        {ZONE_PRESETS[activeRide.zone].label}
                      </h3>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-lg font-bold text-[#0D7377]">
                        ${activeRide.totalFare.toFixed(2)}
                      </div>
                      <div className="text-xs text-zinc-500">
                        incl. ${activeRide.tipAmount.toFixed(2)} driver tip
                      </div>
                    </div>
                  </div>

                  {/* Animated Trip Progress Stepper */}
                  <div className="pt-2">
                    <div className="relative h-2 rounded-full bg-[#F3F1EC] overflow-hidden">
                      <motion.div
                        className="h-full bg-[#0D7377] rounded-full"
                        initial={{width: '10%'}}
                        animate={{
                          width: `${
                            ((Math.max(0, RIDE_STATUS_STEPS.indexOf(activeRide.status)) + 1) /
                              RIDE_STATUS_STEPS.length) *
                            100
                          }%`,
                        }}
                        transition={{duration: 0.45, ease: [0.16, 1, 0.3, 1]}}
                      />
                    </div>
                    <div className="mt-2.5 grid grid-cols-6 gap-1 text-[11px] text-center">
                      {RIDE_STATUS_STEPS.map((step) => {
                        const currentIdx = RIDE_STATUS_STEPS.indexOf(activeRide.status);
                        const stepIdx = RIDE_STATUS_STEPS.indexOf(step);
                        const reached = stepIdx <= currentIdx;
                        return (
                          <span
                            key={step}
                            className={`truncate capitalize ${
                              reached ? 'text-zinc-900 font-semibold' : 'text-zinc-400'
                            }`}
                          >
                            {step.replace('_', ' ')}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E5E0D8] flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-600">
                    <div>
                      Driver:{' '}
                      <strong className="text-zinc-900">
                        {activeRide.driverName || 'Assigning local Rio Rides driver...'}
                      </strong>
                      {activeRide.refundStatus && activeRide.refundStatus !== 'none' && (
                        <span className="ml-2 font-semibold text-[#C25E28]">
                          · Refund: {activeRide.refundStatus.replace('_', ' ')}
                          {activeRide.refundAmount
                            ? ` ($${activeRide.refundAmount.toFixed(2)})`
                            : ''}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {user &&
                        activeRide.riderId === user.uid &&
                        (!activeRide.refundStatus || activeRide.refundStatus === 'none') && (
                          <button
                            type="button"
                            onClick={() =>
                              setRefundModalState({mode: 'rider_request', ride: activeRide})
                            }
                            className="px-3 py-1.5 rounded-xl border border-[#E5E0D8] bg-[#FAF9F6] hover:bg-amber-50 text-xs font-semibold text-[#C25E28] inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Issue / Refund</span>
                          </button>
                        )}
                      {activeRide.status === 'completed' && !activeRide.rated && (
                        <button
                          type="button"
                          onClick={() => setRatingRide(activeRide)}
                          className="px-3.5 py-2 rounded-xl bg-[#C25E28] hover:bg-[#a64d1e] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Star className="w-3.5 h-3.5" />
                          <span>Rate Driver &amp; Add Tip</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {user && activeRide && activeRide.splitEnabled && (
                <SplitFareCard ride={activeRide} currentUserId={user.uid} />
              )}
            </div>

            <div className="lg:col-span-5 space-y-5">
              {user && activeRide ? (
                <EncryptedChatPanel
                  rideId={activeRide.rideId}
                  currentUserId={user.uid}
                  currentUserName={user.displayName || 'Rio User'}
                  onSendSignal={(expiresAtMs) => {
                    wsRef.current?.send(
                      JSON.stringify({
                        type: 'chat:signal',
                        rideId: activeRide.rideId,
                        senderName: user.displayName || 'Rio User',
                        expiresAtMs,
                      })
                    );
                  }}
                  onReceiveEncryptedAlert={(senderName) => {
                    void notify(
                      'New Encrypted Rio Rides Message',
                      `${senderName} sent an expiring trip message.`
                    );
                  }}
                />
              ) : (
                <div className="bg-white border border-[#E5E0D8] rounded-2xl p-6 text-center space-y-3 shadow-sm">
                  <Lock className="w-8 h-8 text-[#0D7377] mx-auto" />
                  <h3 className="text-base font-semibold text-zinc-900">
                    Private Encrypted Expiring Messages
                  </h3>
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    {user
                      ? 'Book a ride or accept a dispatch to open an end-to-end AES-256-GCM expiring chat channel with your driver.'
                      : 'Sign in with Google and book a ride to exchange self-destructing encrypted messages with your driver.'}
                  </p>
                  {!user && (
                    <button
                      type="button"
                      onClick={() => void handleSignIn()}
                      className="px-4 py-2 rounded-xl bg-[#0D7377] text-white text-xs font-semibold"
                    >
                      Sign In with Google
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Sole Driver Dispatch & Messenger UI or Rider Schedule Slots */}
        {activeTab === 'schedule' && (
          isSoleDriver && user ? (
            <DriverMessengerPortal
              currentUserId={user.uid}
              currentUserName={user.displayName || 'Rio Rides Driver'}
              currentUserEmail={user.email || SOLE_DRIVER_EMAIL}
              allRides={allAdminRides}
              schedules={schedules}
              isSharingGps={isSharingGps}
              onToggleGpsBroadcast={handleToggleGpsBroadcast}
              onAcceptRide={handleAcceptRide}
              onUpdateRideStatus={handleUpdateRideStatus}
              onPublishSchedule={handlePublishSchedule}
              onDeleteSchedule={handleDeleteSchedule}
              onOpenOnMap={(rideId) => {
                setSelectedRideId(rideId);
                setActiveTab('track');
              }}
              onOpenRefundModal={(ride) => {
                setRefundModalState({mode: 'driver_issue', ride});
              }}
              onSendChatSignal={(rideId, expiresAtMs) => {
                wsRef.current?.send(
                  JSON.stringify({
                    type: 'chat:signal',
                    rideId,
                    senderName: user.displayName || 'Rio Rides Driver',
                    expiresAtMs,
                  })
                );
              }}
              onNotify={(title, body) => {
                void notify(title, body);
              }}
            />
          ) : (
            <DriverSchedulePanel
              isSignedIn={Boolean(user)}
              isSoleDriver={false}
              currentUserId={user?.uid || ''}
              currentUserName={user?.displayName || 'Rio Driver'}
              drivers={drivers}
              schedules={schedules}
              openRides={openRides}
              activeDriverRides={driverRides}
              isSharingGps={isSharingGps}
              onToggleGpsBroadcast={handleToggleGpsBroadcast}
              onPublishSchedule={handlePublishSchedule}
              onDeleteSchedule={handleDeleteSchedule}
              onBookScheduleSlot={(slot) => {
                setSelectedSchedule(slot);
                if (slot.zone !== 'all') {
                  handleZoneChange(slot.zone);
                }
                setActiveTab('book');
              }}
              onAcceptRide={handleAcceptRide}
              onUpdateRideStatus={handleUpdateRideStatus}
              onRequireSignIn={handleSignIn}
            />
          )
        )}

        {/* My Trips, Receipts & Ratings History */}
        {activeTab === 'trips' && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-zinc-900">My Trips &amp; Receipts</h2>
                <p className="text-sm text-zinc-600">
                  Track scheduled rides, view payment verification, and rate completed trips.
                </p>
              </div>
            </div>

            {!user ? (
              <div className="bg-white border border-[#E5E0D8] rounded-2xl p-8 text-center space-y-3">
                <p className="text-sm text-zinc-600">
                  Sign in with Google to view your booked rides, receipts, and encrypted chats.
                </p>
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  className="px-5 py-2.5 rounded-xl bg-[#0D7377] text-white text-sm font-semibold"
                >
                  Sign In with Google
                </button>
              </div>
            ) : myRides.length === 0 ? (
              <div className="bg-white border border-[#E5E0D8] rounded-2xl p-8 text-center space-y-3">
                <p className="text-sm text-zinc-600">No rides booked yet.</p>
                <button
                  type="button"
                  onClick={() => setActiveTab('book')}
                  className="px-5 py-2.5 rounded-xl bg-[#0D7377] text-white text-sm font-semibold"
                >
                  Book Your First Veguita Ride
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {myRides.map((ride) => (
                  <div
                    key={ride.rideId}
                    className="bg-white border border-[#E5E0D8] rounded-2xl p-5 shadow-sm flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-zinc-500 font-mono tabular-nums">
                        <span>{ride.scheduledFor || 'Immediate Pickup'}</span>
                        <span className="uppercase font-semibold text-[#0D7377]">
                          {ride.status.replace('_', ' ')}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-zinc-900">
                        {ZONE_PRESETS[ride.zone].shortLabel} · {ride.passengers} passenger
                        {ride.passengers > 1 ? 's' : ''}
                      </h3>
                      <div className="text-xs text-zinc-600 space-y-0.5">
                        <div>From: {ride.pickupAddress}</div>
                        <div>To: {ride.dropoffAddress}</div>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-zinc-700 pt-1">
                        Total ${ride.totalFare.toFixed(2)} (Base ${ride.baseFare} + Extra $
                        {ride.extraPassengerFee} + Tip ${ride.tipAmount.toFixed(2)}) ·{' '}
                        {ride.paymentMethod.replace(/_/g, ' ')} ({ride.paymentStatus})
                      </div>
                      {ride.refundStatus && ride.refundStatus !== 'none' && (
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
                          <span className="font-semibold">
                            Refund {ride.refundStatus.replace('_', ' ')}
                            {ride.refundAmount ? `: $${ride.refundAmount.toFixed(2)}` : ''}
                          </span>
                          {ride.refundReason && (
                            <span className="text-amber-800"> · {ride.refundReason}</span>
                          )}
                        </div>
                      )}
                      {user && ride.splitEnabled && (
                        <div className="pt-2">
                          <SplitFareCard ride={ride} currentUserId={user.uid} compact />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E5E0D8]">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRideId(ride.rideId);
                            setActiveTab('track');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-[#F3F1EC] hover:bg-[#E8E4DB] text-xs font-semibold text-zinc-900 inline-flex items-center gap-1.5"
                        >
                          <Navigation className="w-3.5 h-3.5 text-[#0D7377]" />
                          <span>Track &amp; Encrypted Chat</span>
                        </button>

                        {(!ride.refundStatus || ride.refundStatus === 'none') && (
                          <button
                            type="button"
                            onClick={() => setRefundModalState({mode: 'rider_request', ride})}
                            className="px-3 py-2 rounded-xl border border-[#E5E0D8] bg-white hover:bg-amber-50 text-xs font-semibold text-[#C25E28] inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Issue / Refund</span>
                          </button>
                        )}
                      </div>

                      {ride.status === 'completed' && !ride.rated ? (
                        <button
                          type="button"
                          onClick={() => setRatingRide(ride)}
                          className="px-3.5 py-2 rounded-xl bg-[#C25E28] hover:bg-[#a64d1e] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Star className="w-3.5 h-3.5" />
                          <span>Rate &amp; Tip</span>
                        </button>
                      ) : ride.rated ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0D7377]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Rated</span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="max-w-7xl mx-auto px-4 sm:px-6 mt-12 pt-6 border-t border-[#E5E0D8] flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#0D7377]" />
          <span>
            Rio Rides · Veguita &amp; Rio Grande Estates, NM · PayPal {PAYPAL_RECIPIENT} · Cash
            App {CASHAPP_TAG}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Deposits &amp; recurring passes secured by Stripe · Encrypted expiring trip messaging
          </span>
          {user && (
            <button
              type="button"
              onClick={() => setShowProfileModal(true)}
              className="underline hover:text-zinc-900 font-medium"
            >
              Use At Your Own Risk ToS &amp; Profile
            </button>
          )}
        </div>
      </footer>

      {/* Mobile Bottom Navigation Bar (< 15% sticky height cap) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E5E0D8] grid grid-cols-4 h-14"
      >
        {[
          {id: 'book' as const, label: 'Book', Icon: Car},
          {id: 'track' as const, label: 'Track', Icon: MapPin},
          {id: 'schedule' as const, label: isSoleDriver ? 'Driver' : 'Schedule', Icon: Calendar},
          {id: 'trips' as const, label: 'Trips', Icon: Clock},
        ].map(({id, label, Icon}) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active ? 'text-[#0D7377] font-semibold' : 'text-zinc-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <OfflineIndicator />

      {ratingRide && (
        <RatingTipModal
          ride={ratingRide}
          onClose={() => setRatingRide(null)}
          onSubmitRating={handleSubmitRating}
        />
      )}

      {user && showProfileModal && (
        <ProfileAccountModal
          user={user}
          profile={userProfile}
          forceCompletion={!isOnboardingComplete}
          onClose={() => {
            setOnboardingDismissedForSession(true);
            setShowProfileModal(false);
          }}
          onSaved={(updated) => {
            setUserProfile((prev) =>
              prev ? {...prev, ...updated} : ({uid: user.uid, ...updated} as UserProfile)
            );
            void notify(
              'Profile & Verification Saved',
              'Your personal photo, confirmed cell phone, and Terms acceptance are updated.'
            );
          }}
        />
      )}

      {refundModalState && (
        <RefundModal
          mode={refundModalState.mode}
          ride={refundModalState.ride}
          onClose={() => setRefundModalState(null)}
          onSubmitRiderRequest={handleSubmitRiderRefundRequest}
          onSubmitDriverRefund={handleSubmitDriverRefund}
        />
      )}

      {activeSplitCode && (
        <SplitInviteModal
          splitCode={activeSplitCode}
          currentUserId={user?.uid || ''}
          currentUserName={user?.displayName || 'Rio Co-Rider'}
          currentUserEmail={user?.email || ''}
          isSignedIn={Boolean(user)}
          stripeConfigured={stripeConfigured}
          onRequireSignIn={handleSignIn}
          onClose={() => {
            setActiveSplitCode(null);
            window.history.replaceState({}, '', window.location.pathname);
          }}
          onJoinedSplit={(rideId, riderName, amountOwed) => {
            wsRef.current?.send(
              JSON.stringify({
                type: 'split:joined',
                rideId,
                riderName,
                amountOwed,
              })
            );
          }}
        />
      )}
    </div>
  );

  if (!mapsApiKey) {
    return content;
  }

  return (
    <APIProvider
      apiKey={mapsApiKey}
      libraries={['places', 'routes', 'marker']}
      language="en"
      region="US"
    >
      {content}
    </APIProvider>
  );
}
