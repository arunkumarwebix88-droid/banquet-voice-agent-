import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '../lib/firebase.ts';
import { INITIAL_BANQUET_DATA } from '../data/seedData.ts';
import type {
  ActivityLog,
  AdminSettings,
  BanquetSnapshot,
  CalendarSlot,
  CustomerLead,
  FollowUp,
  HallBooking,
  HallPackage,
  HallProfile,
  MediaAsset,
  SiteVisit,
  VoiceSession,
  WhatsAppMessage,
} from '../types/banquet.ts';

const ADMIN_EMAIL = 'arunkumarwebix88@gmail.com';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  firestoreOnline: boolean;
  syncing: boolean;
  snapshot: BanquetSnapshot;
  envStatus: {
    geminiConfigured: boolean;
    whatsappConfigured: boolean;
    n8nConfigured: boolean;
    appUrl: string;
  };
  signInAdmin: () => Promise<void>;
  signOutAdmin: () => Promise<void>;
  refreshPublicCatalog: () => Promise<void>;
  refreshAdminData: () => Promise<void>;
  saveHallProfile: (profile: HallProfile) => Promise<void>;
  savePackage: (pkg: HallPackage) => Promise<void>;
  removePackage: (id: string) => Promise<void>;
  saveMediaAsset: (asset: MediaAsset) => Promise<void>;
  removeMediaAsset: (id: string) => Promise<void>;
  saveCalendarSlot: (slot: CalendarSlot) => Promise<void>;
  removeCalendarSlot: (dateKey: string) => Promise<void>;
  saveLead: (lead: CustomerLead, isNew?: boolean) => Promise<void>;
  saveBooking: (booking: HallBooking, isNew?: boolean) => Promise<void>;
  saveSiteVisit: (visit: SiteVisit, isNew?: boolean) => Promise<void>;
  saveFollowUp: (followUp: FollowUp, isNew?: boolean) => Promise<void>;
  saveSettings: (settings: AdminSettings) => Promise<void>;
  appendActivityLog: (log: Omit<ActivityLog, 'id' | 'createdAt'>) => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

function normalizeTimestamps<T extends Record<string, unknown>>(raw: T): T {
  const copy: Record<string, unknown> = { ...raw };
  for (const key of ['createdAt', 'updatedAt']) {
    const val = copy[key];
    if (val instanceof Timestamp) {
      copy[key] = val.toDate().toISOString();
    } else if (val && typeof val === 'object' && 'seconds' in (val as Record<string, unknown>)) {
      const secs = Number((val as { seconds: number }).seconds || 0);
      copy[key] = new Date(secs * 1000).toISOString();
    }
  }
  return copy as T;
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [firestoreOnline, setFirestoreOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [snapshot, setSnapshot] = useState<BanquetSnapshot>(INITIAL_BANQUET_DATA);
  const [envStatus, setEnvStatus] = useState({
    geminiConfigured: true,
    whatsappConfigured: false,
    n8nConfigured: false,
    appUrl: '',
  });

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const pushStateToServer = useCallback(
    async (partial: Partial<BanquetSnapshot>) => {
      try {
        const token = await getIdToken();
        if (!token) return;
        await fetch('/api/admin/sync-state', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(partial),
        });
      } catch {
        // non-blocking sync to server mirror
      }
    },
    [getIdToken]
  );

  const refreshPublicCatalog = useCallback(async () => {
    try {
      const resp = await fetch('/api/public/catalog');
      if (resp.ok) {
        const data = await resp.json();
        setSnapshot((prev) => ({
          ...prev,
          hallProfile: data.hallProfile || prev.hallProfile,
          packages: data.packages || prev.packages,
          mediaLibrary: data.mediaLibrary || prev.mediaLibrary,
          calendarSlots: data.calendarSlots || prev.calendarSlots,
        }));
      }
    } catch {
      // ignore offline
    }
  }, []);

  const seedFirestoreIfEmpty = useCallback(async (uid: string) => {
    const hallSnap = await getDocs(query(collection(db, 'hall_profile'), limit(1)));
    if (!hallSnap.empty) return false;

    const batchItems: Array<Promise<void>> = [];
    const {
      id: _hid,
      updatedAt: _hu,
      updatedBy: _hub,
      ...hallBody
    } = INITIAL_BANQUET_DATA.hallProfile;
    batchItems.push(
      setDoc(doc(db, 'hall_profile', 'main'), {
        ...hallBody,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      })
    );

    for (const pkg of INITIAL_BANQUET_DATA.packages) {
      const { id, updatedAt: _u, ...rest } = pkg;
      batchItems.push(setDoc(doc(db, 'packages', id), { ...rest, updatedAt: serverTimestamp() }));
    }
    for (const media of INITIAL_BANQUET_DATA.mediaLibrary) {
      const { id, createdAt: _c, ...rest } = media;
      batchItems.push(setDoc(doc(db, 'media_library', id), { ...rest, createdAt: serverTimestamp() }));
    }
    for (const slot of INITIAL_BANQUET_DATA.calendarSlots) {
      const { id, updatedAt: _u, ...rest } = slot;
      batchItems.push(
        setDoc(doc(db, 'availability_calendar', id), { ...rest, updatedAt: serverTimestamp() })
      );
    }
    for (const lead of INITIAL_BANQUET_DATA.leads) {
      const { id, createdAt: _c, updatedAt: _u, ...rest } = lead;
      batchItems.push(
        setDoc(doc(db, 'leads', id), {
          ...rest,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    for (const bk of INITIAL_BANQUET_DATA.bookings) {
      const { id, createdAt: _c, updatedAt: _u, ...rest } = bk;
      batchItems.push(
        setDoc(doc(db, 'bookings', id), {
          ...rest,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    for (const sv of INITIAL_BANQUET_DATA.siteVisits) {
      const { id, createdAt: _c, updatedAt: _u, ...rest } = sv;
      batchItems.push(
        setDoc(doc(db, 'site_visits', id), {
          ...rest,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    for (const vs of INITIAL_BANQUET_DATA.voiceSessions) {
      const { id, createdAt: _c, ...rest } = vs;
      batchItems.push(
        setDoc(doc(db, 'voice_sessions', id), { ...rest, createdAt: serverTimestamp() })
      );
    }
    for (const fu of INITIAL_BANQUET_DATA.followUps) {
      const { id, createdAt: _c, updatedAt: _u, ...rest } = fu;
      batchItems.push(
        setDoc(doc(db, 'follow_ups', id), {
          ...rest,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    for (const log of INITIAL_BANQUET_DATA.activityLogs) {
      const { id, createdAt: _c, ...rest } = log;
      batchItems.push(
        setDoc(doc(db, 'activity_logs', id), { ...rest, createdAt: serverTimestamp() })
      );
    }
    const { id: _sid, updatedAt: _su, ...settingsBody } = INITIAL_BANQUET_DATA.adminSettings;
    batchItems.push(
      setDoc(doc(db, 'admin_settings', 'default'), {
        ...settingsBody,
        updatedAt: serverTimestamp(),
      })
    );

    await Promise.all(batchItems);
    return true;
  }, []);

  const refreshAdminData = useCallback(async () => {
    if (!auth.currentUser || !isAdmin) return;
    setSyncing(true);
    try {
      const uid = auth.currentUser.uid;
      try {
        await setDoc(
          doc(db, 'admins', uid),
          {
            uid,
            email: auth.currentUser.email || ADMIN_EMAIL,
            displayName: auth.currentUser.displayName || 'Banquet Admin',
            role: 'admin',
            createdAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch {
        // Admin doc may already exist with immutable createdAt
      }

      await seedFirestoreIfEmpty(uid);

      // Reconcile any events captured on backend from Voice Agent / WhatsApp webhooks
      const token = await auth.currentUser.getIdToken();
      let serverWaMessages: WhatsAppMessage[] = [];
      if (token) {
        const srvResp = await fetch('/api/admin/snapshot', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (srvResp.ok) {
          const srvData = await srvResp.json();
          if (srvData.envStatus) setEnvStatus(srvData.envStatus);
          serverWaMessages = srvData.snapshot?.whatsappMessages || [];

          const pending = srvData.pendingSyncEvents || [];
          const ackIds: string[] = [];
          for (const ev of pending) {
            try {
              const cleanPayload = { ...ev.payload };
              delete cleanPayload.id;
              if ('createdAt' in cleanPayload) cleanPayload.createdAt = serverTimestamp();
              if ('updatedAt' in cleanPayload) cleanPayload.updatedAt = serverTimestamp();
              await setDoc(doc(db, ev.collection, ev.docId), cleanPayload);
              ackIds.push(ev.id);
            } catch (syncErr) {
              console.warn('Sync item skipped:', ev.collection, ev.docId, syncErr);
            }
          }
          if (ackIds.length > 0) {
            await fetch('/api/admin/sync-ack', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ ids: ackIds }),
            });
          }
        }
      }

      const [
        hallSnap,
        pkgSnap,
        mediaSnap,
        calSnap,
        leadSnap,
        bookSnap,
        visitSnap,
        voiceSnap,
        followSnap,
        logSnap,
        settingsSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'hall_profile'), limit(5))),
        getDocs(query(collection(db, 'packages'), limit(30))),
        getDocs(query(collection(db, 'media_library'), limit(50))),
        getDocs(query(collection(db, 'availability_calendar'), limit(120))),
        getDocs(query(collection(db, 'leads'), orderBy('updatedAt', 'desc'), limit(80))),
        getDocs(query(collection(db, 'bookings'), orderBy('updatedAt', 'desc'), limit(80))),
        getDocs(query(collection(db, 'site_visits'), orderBy('updatedAt', 'desc'), limit(60))),
        getDocs(query(collection(db, 'voice_sessions'), orderBy('createdAt', 'desc'), limit(60))),
        getDocs(query(collection(db, 'follow_ups'), orderBy('updatedAt', 'desc'), limit(60))),
        getDocs(query(collection(db, 'activity_logs'), orderBy('createdAt', 'desc'), limit(80))),
        getDocs(query(collection(db, 'admin_settings'), limit(5))),
      ]);

      const hallDoc = hallSnap.docs[0];
      const hallProfile: HallProfile = hallDoc
        ? normalizeTimestamps({ id: hallDoc.id, ...(hallDoc.data() as Omit<HallProfile, 'id'>) })
        : INITIAL_BANQUET_DATA.hallProfile;

      const packages = pkgSnap.docs.map((d) =>
        normalizeTimestamps({ id: d.id, ...(d.data() as Omit<HallPackage, 'id'>) })
      );
      const mediaLibrary = mediaSnap.docs.map((d) =>
        normalizeTimestamps({ id: d.id, ...(d.data() as Omit<MediaAsset, 'id'>) })
      );
      const calendarSlots = calSnap.docs.map((d) =>
        normalizeTimestamps({ id: d.id, ...(d.data() as Omit<CalendarSlot, 'id'>) })
      );
      const leads = leadSnap.docs.map((d) =>
        normalizeTimestamps({ id: d.id, ...(d.data() as Omit<CustomerLead, 'id'>) })
      );
      const bookings = bookSnap.docs.map((d) =>
        normalizeTimestamps({ id: d.id, ...(d.data() as Omit<HallBooking, 'id'>) })
      );
      const siteVisits = visitSnap.docs.map((d) =>
        normalizeTimestamps({ id: d.id, ...(d.data() as Omit<SiteVisit, 'id'>) })
      );
      const voiceSessions = voiceSnap.docs.map((d) =>
        normalizeTimestamps({ id: d.id, ...(d.data() as Omit<VoiceSession, 'id'>) })
      );
      const followUps = followSnap.docs.map((d) =>
        normalizeTimestamps({ id: d.id, ...(d.data() as Omit<FollowUp, 'id'>) })
      );
      const activityLogs = logSnap.docs.map((d) =>
        normalizeTimestamps({ id: d.id, ...(d.data() as Omit<ActivityLog, 'id'>) })
      );
      const settingsDoc = settingsSnap.docs[0];
      const adminSettings: AdminSettings = settingsDoc
        ? normalizeTimestamps({
            id: settingsDoc.id,
            ...(settingsDoc.data() as Omit<AdminSettings, 'id'>),
          })
        : INITIAL_BANQUET_DATA.adminSettings;

      const nextSnap: BanquetSnapshot = {
        hallProfile,
        packages: packages.length > 0 ? packages : INITIAL_BANQUET_DATA.packages,
        mediaLibrary: mediaLibrary.length > 0 ? mediaLibrary : INITIAL_BANQUET_DATA.mediaLibrary,
        calendarSlots,
        leads,
        bookings,
        siteVisits,
        voiceSessions,
        followUps,
        activityLogs,
        whatsappMessages: serverWaMessages,
        adminSettings,
      };
      setSnapshot(nextSnap);
      await pushStateToServer(nextSnap);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'admin_crm');
    } finally {
      setSyncing(false);
    }
  }, [isAdmin, pushStateToServer, seedFirestoreIfEmpty]);

  useEffect(() => {
    void testFirestoreConnection().then(setFirestoreOnline);
    void refreshPublicCatalog();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, [refreshPublicCatalog]);

  useEffect(() => {
    if (authReady && isAdmin) {
      void refreshAdminData();
    }
  }, [authReady, isAdmin, refreshAdminData]);

  const signInAdmin = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const signOutAdmin = async () => {
    await signOut(auth);
  };

  const appendActivityLog = async (log: Omit<ActivityLog, 'id' | 'createdAt'>) => {
    const id = `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const path = `activity_logs/${id}`;
    try {
      await setDoc(doc(db, 'activity_logs', id), {
        ...log,
        createdAt: serverTimestamp(),
      });
      const localLog: ActivityLog = { ...log, id, createdAt: new Date().toISOString() };
      setSnapshot((prev) => ({
        ...prev,
        activityLogs: [localLog, ...prev.activityLogs].slice(0, 100),
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const saveHallProfile = async (profile: HallProfile) => {
    if (!auth.currentUser) return;
    const { id: _id, updatedAt: _u, ...rest } = profile;
    const path = 'hall_profile/main';
    try {
      await setDoc(doc(db, 'hall_profile', 'main'), {
        ...rest,
        updatedBy: auth.currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      const updated = { ...profile, id: 'main', updatedBy: auth.currentUser.uid, updatedAt: new Date().toISOString() };
      setSnapshot((prev) => ({ ...prev, hallProfile: updated }));
      await pushStateToServer({ hallProfile: updated });
      await appendActivityLog({
        actor: auth.currentUser.email || 'Admin',
        action: 'Updated Hall Profile',
        entityType: 'HallProfile',
        entityId: 'main',
        details: `Updated venue info, capacity (${profile.capacityMin}-${profile.capacityMax}), and facilities.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const savePackage = async (pkg: HallPackage) => {
    const { id, updatedAt: _u, ...rest } = pkg;
    const path = `packages/${id}`;
    try {
      await setDoc(doc(db, 'packages', id), { ...rest, updatedAt: serverTimestamp() });
      const updated = { ...pkg, updatedAt: new Date().toISOString() };
      setSnapshot((prev) => {
        const exists = prev.packages.some((p) => p.id === id);
        const packages = exists
          ? prev.packages.map((p) => (p.id === id ? updated : p))
          : [updated, ...prev.packages];
        void pushStateToServer({ packages });
        return { ...prev, packages };
      });
      await appendActivityLog({
        actor: auth.currentUser?.email || 'Admin',
        action: 'Saved Banquet Package',
        entityType: 'HallPackage',
        entityId: id,
        details: `${pkg.name} — ₹${pkg.pricePerPlate}/plate + ₹${pkg.hallRentalFee} rental.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const removePackage = async (id: string) => {
    const path = `packages/${id}`;
    try {
      await deleteDoc(doc(db, 'packages', id));
      setSnapshot((prev) => {
        const packages = prev.packages.filter((p) => p.id !== id);
        void pushStateToServer({ packages });
        return { ...prev, packages };
      });
      await appendActivityLog({
        actor: auth.currentUser?.email || 'Admin',
        action: 'Deleted Package',
        entityType: 'HallPackage',
        entityId: id,
        details: `Removed package ${id}.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const saveMediaAsset = async (asset: MediaAsset) => {
    const { id, createdAt: _c, ...rest } = asset;
    const path = `media_library/${id}`;
    try {
      await setDoc(doc(db, 'media_library', id), { ...rest, createdAt: serverTimestamp() });
      const updated = { ...asset, createdAt: new Date().toISOString() };
      setSnapshot((prev) => {
        const mediaLibrary = [updated, ...prev.mediaLibrary.filter((m) => m.id !== id)];
        void pushStateToServer({ mediaLibrary });
        return { ...prev, mediaLibrary };
      });
      await appendActivityLog({
        actor: auth.currentUser?.email || 'Admin',
        action: 'Added Media Asset',
        entityType: 'MediaAsset',
        entityId: id,
        details: `${asset.type.toUpperCase()}: ${asset.title}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const removeMediaAsset = async (id: string) => {
    const path = `media_library/${id}`;
    try {
      await deleteDoc(doc(db, 'media_library', id));
      setSnapshot((prev) => {
        const mediaLibrary = prev.mediaLibrary.filter((m) => m.id !== id);
        void pushStateToServer({ mediaLibrary });
        return { ...prev, mediaLibrary };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const saveCalendarSlot = async (slot: CalendarSlot) => {
    const { id, updatedAt: _u, ...rest } = slot;
    const path = `availability_calendar/${id}`;
    try {
      await setDoc(doc(db, 'availability_calendar', id), { ...rest, updatedAt: serverTimestamp() });
      const updated = { ...slot, updatedAt: new Date().toISOString() };
      setSnapshot((prev) => {
        const calendarSlots = [...prev.calendarSlots.filter((c) => c.id !== id), updated];
        void pushStateToServer({ calendarSlots });
        return { ...prev, calendarSlots };
      });
      await appendActivityLog({
        actor: auth.currentUser?.email || 'Admin',
        action: 'Updated Calendar Date',
        entityType: 'CalendarSlot',
        entityId: id,
        details: `${slot.date} (${slot.slotType}) marked ${slot.status}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const removeCalendarSlot = async (dateKey: string) => {
    const path = `availability_calendar/${dateKey}`;
    try {
      await deleteDoc(doc(db, 'availability_calendar', dateKey));
      setSnapshot((prev) => {
        const calendarSlots = prev.calendarSlots.filter((c) => c.id !== dateKey);
        void pushStateToServer({ calendarSlots });
        return { ...prev, calendarSlots };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const saveLead = async (lead: CustomerLead, isNew = false) => {
    const { id, createdAt: _c, updatedAt: _u, ...rest } = lead;
    const path = `leads/${id}`;
    try {
      await setDoc(
        doc(db, 'leads', id),
        {
          ...rest,
          ...(isNew ? { createdAt: serverTimestamp() } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: !isNew }
      );
      const updated = { ...lead, updatedAt: new Date().toISOString() };
      setSnapshot((prev) => {
        const leads = isNew
          ? [updated, ...prev.leads]
          : prev.leads.map((l) => (l.id === id ? updated : l));
        void pushStateToServer({ leads });
        return { ...prev, leads };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const saveBooking = async (booking: HallBooking, isNew = false) => {
    const { id, createdAt: _c, updatedAt: _u, ...rest } = booking;
    const path = `bookings/${id}`;
    try {
      await setDoc(
        doc(db, 'bookings', id),
        {
          ...rest,
          ...(isNew ? { createdAt: serverTimestamp() } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: !isNew }
      );
      const updated = { ...booking, updatedAt: new Date().toISOString() };
      setSnapshot((prev) => {
        const bookings = isNew
          ? [updated, ...prev.bookings]
          : prev.bookings.map((b) => (b.id === id ? updated : b));
        void pushStateToServer({ bookings });
        return { ...prev, bookings };
      });
      // Synchronize calendar slot automatically based on booking status
      if (booking.status === 'Confirmed' || booking.status === 'Pending Advance') {
        await saveCalendarSlot({
          id: booking.eventDate,
          date: booking.eventDate,
          status: booking.status === 'Confirmed' ? 'Booked' : 'Tentative Hold',
          slotType: booking.slotType,
          note: `${booking.eventType} — ${booking.customerName}`,
          updatedAt: new Date().toISOString(),
        });
      } else if (booking.status === 'Cancelled') {
        await removeCalendarSlot(booking.eventDate);
      }
      await appendActivityLog({
        actor: auth.currentUser?.email || 'Admin',
        action: isNew ? 'Created Booking' : 'Updated Booking',
        entityType: 'HallBooking',
        entityId: id,
        details: `${booking.customerName} on ${booking.eventDate} — Status: ${booking.status}, Payment: ${booking.paymentStatus}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const saveSiteVisit = async (visit: SiteVisit, isNew = false) => {
    const { id, createdAt: _c, updatedAt: _u, ...rest } = visit;
    const path = `site_visits/${id}`;
    try {
      await setDoc(
        doc(db, 'site_visits', id),
        {
          ...rest,
          ...(isNew ? { createdAt: serverTimestamp() } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: !isNew }
      );
      const updated = { ...visit, updatedAt: new Date().toISOString() };
      setSnapshot((prev) => {
        const siteVisits = isNew
          ? [updated, ...prev.siteVisits]
          : prev.siteVisits.map((v) => (v.id === id ? updated : v));
        void pushStateToServer({ siteVisits });
        return { ...prev, siteVisits };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const saveFollowUp = async (followUp: FollowUp, isNew = false) => {
    const { id, createdAt: _c, updatedAt: _u, ...rest } = followUp;
    const path = `follow_ups/${id}`;
    try {
      await setDoc(
        doc(db, 'follow_ups', id),
        {
          ...rest,
          ...(isNew ? { createdAt: serverTimestamp() } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: !isNew }
      );
      const updated = { ...followUp, updatedAt: new Date().toISOString() };
      setSnapshot((prev) => {
        const followUps = isNew
          ? [updated, ...prev.followUps]
          : prev.followUps.map((f) => (f.id === id ? updated : f));
        void pushStateToServer({ followUps });
        return { ...prev, followUps };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const saveSettings = async (settings: AdminSettings) => {
    const { id: _id, updatedAt: _u, ...rest } = settings;
    const path = 'admin_settings/default';
    try {
      await setDoc(doc(db, 'admin_settings', 'default'), {
        ...rest,
        updatedAt: serverTimestamp(),
      });
      const updated = { ...settings, id: 'default', updatedAt: new Date().toISOString() };
      setSnapshot((prev) => ({ ...prev, adminSettings: updated }));
      await pushStateToServer({ adminSettings: updated });
      await appendActivityLog({
        actor: auth.currentUser?.email || 'Admin',
        action: 'Updated Admin Settings',
        entityType: 'AdminSettings',
        entityId: 'default',
        details: `Voice: ${settings.aiVoiceName}, Default Language: ${settings.defaultLanguage}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        firestoreOnline,
        syncing,
        snapshot,
        envStatus,
        signInAdmin,
        signOutAdmin,
        refreshPublicCatalog,
        refreshAdminData,
        saveHallProfile,
        savePackage,
        removePackage,
        saveMediaAsset,
        removeMediaAsset,
        saveCalendarSlot,
        removeCalendarSlot,
        saveLead,
        saveBooking,
        saveSiteVisit,
        saveFollowUp,
        saveSettings,
        appendActivityLog,
        getIdToken,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useFirebase must be used within FirebaseProvider');
  return ctx;
}
