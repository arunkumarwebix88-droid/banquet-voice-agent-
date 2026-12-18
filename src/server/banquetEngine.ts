import fs from 'fs';
import path from 'path';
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
  SlotType,
  TranscriptLine,
  VoiceLanguage,
  VoiceSession,
  WhatsAppMessage,
} from '../types/banquet.ts';
import { INITIAL_BANQUET_DATA } from '../data/seedData.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'banquet-store.json');

export interface PendingSyncEvent {
  id: string;
  collection:
    | 'leads'
    | 'bookings'
    | 'site_visits'
    | 'voice_sessions'
    | 'follow_ups'
    | 'activity_logs'
    | 'availability_calendar';
  docId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

interface ServerStore extends BanquetSnapshot {
  pendingSyncEvents: PendingSyncEvent[];
}

function cloneInitial(): ServerStore {
  return {
    ...JSON.parse(JSON.stringify(INITIAL_BANQUET_DATA)),
    pendingSyncEvents: [],
  };
}

let store: ServerStore = loadStore();

function loadStore(): ServerStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as ServerStore;
      if (parsed && parsed.hallProfile && Array.isArray(parsed.packages)) {
        return {
          ...cloneInitial(),
          ...parsed,
          pendingSyncEvents: parsed.pendingSyncEvents ?? [],
        };
      }
    }
  } catch (err) {
    console.error('Failed to load server store, initializing defaults:', err);
  }
  const initial = cloneInitial();
  saveStore(initial);
  return initial;
}

function saveStore(next: ServerStore = store): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf-8');
    fs.renameSync(tmp, STORE_PATH);
  } catch (err) {
    console.error('Failed to persist server store:', err);
  }
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function enqueueSync(
  collection: PendingSyncEvent['collection'],
  docId: string,
  payload: Record<string, unknown>
): void {
  store.pendingSyncEvents.push({
    id: uid('sync'),
    collection,
    docId,
    payload,
    createdAt: nowIso(),
  });
  if (store.pendingSyncEvents.length > 200) {
    store.pendingSyncEvents = store.pendingSyncEvents.slice(-200);
  }
}

export function getPublicCatalog() {
  return {
    hallProfile: store.hallProfile,
    packages: store.packages.filter((p) => p.isActive),
    mediaLibrary: store.mediaLibrary,
    calendarSlots: store.calendarSlots,
    aiSettings: {
      aiPersonaName: store.adminSettings.aiPersonaName,
      aiVoiceName: store.adminSettings.aiVoiceName,
      defaultLanguage: store.adminSettings.defaultLanguage,
      whatsappDisplayNumber: store.adminSettings.whatsappDisplayNumber,
    },
  };
}

export function getFullSnapshot(): ServerStore {
  return store;
}

export function consumePendingSyncEvents(): PendingSyncEvent[] {
  return store.pendingSyncEvents;
}

export function ackPendingSyncEvents(ids: string[]): void {
  const idSet = new Set(ids);
  store.pendingSyncEvents = store.pendingSyncEvents.filter((e) => !idSet.has(e.id));
  saveStore();
}

export function syncSnapshotFromFirestore(partial: Partial<BanquetSnapshot>): void {
  if (partial.hallProfile) store.hallProfile = partial.hallProfile;
  if (partial.packages) store.packages = partial.packages;
  if (partial.mediaLibrary) store.mediaLibrary = partial.mediaLibrary;
  if (partial.calendarSlots) store.calendarSlots = partial.calendarSlots;
  if (partial.leads) store.leads = partial.leads;
  if (partial.bookings) store.bookings = partial.bookings;
  if (partial.siteVisits) store.siteVisits = partial.siteVisits;
  if (partial.voiceSessions) store.voiceSessions = partial.voiceSessions;
  if (partial.followUps) store.followUps = partial.followUps;
  if (partial.activityLogs) store.activityLogs = partial.activityLogs;
  if (partial.adminSettings) store.adminSettings = partial.adminSettings;
  saveStore();
}

function addLog(actor: string, action: string, entityType: string, entityId: string, details: string): ActivityLog {
  const log: ActivityLog = {
    id: uid('log'),
    actor,
    action,
    entityType,
    entityId,
    details,
    createdAt: nowIso(),
  };
  store.activityLogs.unshift(log);
  if (store.activityLogs.length > 250) {
    store.activityLogs = store.activityLogs.slice(0, 250);
  }
  enqueueSync('activity_logs', log.id, log as unknown as Record<string, unknown>);
  return log;
}

function slotsConflict(existingSlot: SlotType, requestedSlot: SlotType): boolean {
  if (existingSlot === 'Full Day' || requestedSlot === 'Full Day') return true;
  return existingSlot === requestedSlot;
}

export function isValidDateStr(dateStr: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr);
}

export function checkDateAvailability(eventDate: string, requestedSlot: SlotType = 'Full Day') {
  if (!isValidDateStr(eventDate)) {
    return {
      available: false,
      eventDate,
      requestedSlot,
      reason: 'Invalid date format. Please provide date in YYYY-MM-DD format.',
    };
  }

  const today = new Date().toISOString().slice(0, 10);
  if (eventDate < today) {
    return {
      available: false,
      eventDate,
      requestedSlot,
      reason: 'This date is in the past. Please choose an upcoming date.',
    };
  }

  const blockedSlot = store.calendarSlots.find(
    (s) => s.date === eventDate && s.status !== 'Available' && slotsConflict(s.slotType, requestedSlot)
  );
  if (blockedSlot) {
    return {
      available: false,
      eventDate,
      requestedSlot,
      status: blockedSlot.status,
      conflictingSlot: blockedSlot.slotType,
      reason: `${eventDate} (${blockedSlot.slotType}) is currently marked as ${blockedSlot.status}${blockedSlot.note ? `: ${blockedSlot.note}` : ''}.`,
    };
  }

  const activeBooking = store.bookings.find(
    (b) =>
      b.eventDate === eventDate &&
      b.status !== 'Cancelled' &&
      b.status !== 'New Enquiry' &&
      slotsConflict(b.slotType, requestedSlot)
  );
  if (activeBooking) {
    return {
      available: false,
      eventDate,
      requestedSlot,
      status: activeBooking.status,
      conflictingSlot: activeBooking.slotType,
      reason: `${eventDate} (${activeBooking.slotType}) already has a ${activeBooking.status} booking.`,
    };
  }

  // Suggest nearby available dates if needed, or confirm open
  const occupiedOnDate = store.bookings
    .filter((b) => b.eventDate === eventDate && b.status !== 'Cancelled' && b.status !== 'New Enquiry')
    .map((b) => b.slotType);

  return {
    available: true,
    eventDate,
    requestedSlot,
    status: 'Available',
    occupiedSlotsOnDate: occupiedOnDate,
    message: `${eventDate} is available for a ${requestedSlot} booking at ${store.hallProfile.name}.`,
  };
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function dispatchN8nWebhook(eventType: string, payload: Record<string, unknown>) {
  const url = process.env.N8N_WEBHOOK_URL || store.adminSettings.n8nWebhookUrl;
  if (!url || !isSafeWebhookUrl(url)) {
    return { dispatched: false, reason: 'No valid external n8n webhook URL configured' };
  }
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (process.env.N8N_WEBHOOK_SECRET) {
      headers['x-webhook-secret'] = process.env.N8N_WEBHOOK_SECRET;
    }
    const resp = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        eventType,
        hallName: store.hallProfile.name,
        timestamp: nowIso(),
        payload,
      }),
    });
    return { dispatched: resp.ok, status: resp.status };
  } catch (err) {
    return { dispatched: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function normalizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, '');
}

export async function sendWhatsAppMessage(params: {
  phone: string;
  customerName: string;
  messageType: 'text' | 'image' | 'document';
  body: string;
  mediaUrl?: string;
}) {
  const cleanPhone = normalizePhone(params.phone);
  const waRecord: WhatsAppMessage = {
    id: uid('wa'),
    direction: 'outbound',
    phone: params.phone,
    customerName: params.customerName || 'Guest',
    messageType: params.messageType,
    body: params.body,
    mediaUrl: params.mediaUrl,
    status: 'queued',
    createdAt: nowIso(),
  };

  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (token && phoneNumberId && cleanPhone.length >= 8) {
    try {
      const recipientDigits = cleanPhone.replace(/^\+/, '');
      const graphPayload: Record<string, unknown> = {
        messaging_product: 'whatsapp',
        to: recipientDigits,
      };
      if (params.messageType === 'image' && params.mediaUrl) {
        const absoluteUrl = params.mediaUrl.startsWith('http')
          ? params.mediaUrl
          : `${process.env.APP_URL || ''}${params.mediaUrl}`;
        graphPayload.type = 'image';
        graphPayload.image = { link: absoluteUrl, caption: params.body };
      } else if (params.messageType === 'document' && params.mediaUrl) {
        const absoluteUrl = params.mediaUrl.startsWith('http')
          ? params.mediaUrl
          : `${process.env.APP_URL || ''}${params.mediaUrl}`;
        graphPayload.type = 'document';
        graphPayload.document = { link: absoluteUrl, caption: params.body, filename: 'Banquet_Packages.pdf' };
      } else {
        graphPayload.type = 'text';
        graphPayload.text = { body: params.body };
      }

      const resp = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(graphPayload),
      });
      waRecord.status = resp.ok ? 'delivered' : 'failed';
    } catch {
      waRecord.status = 'failed';
    }
  } else {
    waRecord.status = 'queued';
  }

  store.whatsappMessages.unshift(waRecord);
  if (store.whatsappMessages.length > 200) {
    store.whatsappMessages = store.whatsappMessages.slice(0, 200);
  }
  saveStore();
  return waRecord;
}

export async function notifyAdminWhatsApp(summaryText: string) {
  const adminPhone = process.env.ADMIN_WHATSAPP_NUMBER || store.hallProfile.whatsappNumber;
  if (!store.adminSettings.notifyAdminOnEnquiry || !adminPhone) return null;
  return sendWhatsAppMessage({
    phone: adminPhone,
    customerName: 'Banquet Admin',
    messageType: 'text',
    body: `[${store.hallProfile.name} Alert] ${summaryText}`,
  });
}

function upsertLead(input: {
  customerName: string;
  phone: string;
  eventType?: string;
  preferredDate?: string;
  guestCount?: number;
  source?: CustomerLead['source'];
  language?: VoiceLanguage;
  status?: CustomerLead['status'];
  notes?: string;
}): CustomerLead {
  const norm = normalizePhone(input.phone);
  const existing = store.leads.find((l) => normalizePhone(l.phone) === norm && norm.length >= 6);
  const ts = nowIso();
  if (existing) {
    existing.customerName = input.customerName || existing.customerName;
    if (input.eventType) existing.eventType = input.eventType;
    if (input.preferredDate) existing.preferredDate = input.preferredDate;
    if (typeof input.guestCount === 'number' && input.guestCount > 0) existing.guestCount = input.guestCount;
    if (input.language) existing.language = input.language;
    if (input.status) existing.status = input.status;
    if (input.notes) existing.notes = `${existing.notes ? existing.notes + ' | ' : ''}${input.notes}`.slice(0, 1500);
    existing.updatedAt = ts;
    enqueueSync('leads', existing.id, existing as unknown as Record<string, unknown>);
    return existing;
  }

  const created: CustomerLead = {
    id: uid('lead'),
    customerName: input.customerName || 'Guest Caller',
    phone: input.phone,
    email: '',
    eventType: input.eventType || 'Banquet Event',
    preferredDate: input.preferredDate || '',
    guestCount: input.guestCount || 150,
    source: input.source || 'Voice Agent',
    language: input.language || 'Hinglish',
    status: input.status || 'New',
    notes: input.notes || '',
    createdAt: ts,
    updatedAt: ts,
  };
  store.leads.unshift(created);
  enqueueSync('leads', created.id, created as unknown as Record<string, unknown>);
  return created;
}

export interface AgentActionExecution {
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

export async function executeAgentAction(
  name: string,
  rawArgs: Record<string, unknown>,
  context: { source: 'Voice Agent' | 'WhatsApp'; language: VoiceLanguage }
): Promise<AgentActionExecution> {
  const args = rawArgs || {};
  const actor = context.source === 'WhatsApp' ? 'AI WhatsApp Executive' : 'AI Voice Executive';

  switch (name) {
    case 'check_availability': {
      const eventDate = String(args.eventDate || '').trim();
      const slotType = (['Full Day', 'Day', 'Evening'].includes(String(args.slotType))
        ? String(args.slotType)
        : 'Full Day') as SlotType;
      const result = checkDateAvailability(eventDate, slotType);
      addLog(actor, 'Checked Availability', 'CalendarSlot', eventDate || 'unknown', JSON.stringify(result));
      saveStore();
      return { name, args, result };
    }

    case 'get_hall_packages_and_pricing': {
      const guestCount = Number(args.guestCount || 0);
      const eventType = String(args.eventType || '').toLowerCase();
      const activePackages = store.packages.filter((p) => p.isActive);
      const matched = activePackages
        .filter((p) => !eventType || p.category.toLowerCase().includes(eventType) || p.category === 'All Events')
        .map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          pricePerPlate: p.pricePerPlate,
          hallRentalFee: p.hallRentalFee,
          minGuests: p.minGuests,
          maxGuests: p.maxGuests,
          estimatedTotalForGuests:
            guestCount > 0 ? p.pricePerPlate * guestCount + p.hallRentalFee : undefined,
          inclusions: p.inclusions,
          menuHighlights: p.menuHighlights,
        }));
      const result = {
        hallName: store.hallProfile.name,
        capacity: `${store.hallProfile.capacityMin} to ${store.hallProfile.capacityMax} guests`,
        parkingCapacity: `${store.hallProfile.parkingCapacity} valet cars`,
        facilities: store.hallProfile.facilities,
        packages: matched.length > 0 ? matched : activePackages,
      };
      return { name, args, result };
    }

    case 'share_hall_photos_whatsapp': {
      const phone = String(args.phone || '').trim();
      const category = String(args.category || '').toLowerCase();
      const photos = store.mediaLibrary.filter(
        (m) => m.type === 'photo' && (!category || m.category.toLowerCase().includes(category))
      );
      const chosen = (photos.length > 0 ? photos : store.mediaLibrary.filter((m) => m.type === 'photo')).slice(0, 3);
      if (phone) {
        for (const photo of chosen) {
          await sendWhatsAppMessage({
            phone,
            customerName: String(args.customerName || 'Guest'),
            messageType: 'image',
            body: `${photo.title} — ${photo.caption}`,
            mediaUrl: photo.url,
          });
        }
      }
      addLog(actor, 'Shared Hall Photos on WhatsApp', 'MediaAsset', chosen.map((c) => c.id).join(','), `Sent ${chosen.length} photos to ${phone || 'caller UI'}`);
      saveStore();
      return {
        name,
        args,
        result: {
          sent: true,
          phone: phone || 'In-app preview',
          photos: chosen.map((p) => ({ title: p.title, category: p.category, url: p.url, caption: p.caption })),
        },
      };
    }

    case 'send_package_pdf_whatsapp': {
      const phone = String(args.phone || '').trim();
      const pkgQuery = String(args.packageName || '').toLowerCase();
      const pkg = store.packages.find((p) => p.name.toLowerCase().includes(pkgQuery));
      const pdfAsset = store.mediaLibrary.find((m) => m.type === 'pdf');
      const pdfUrl = pkg?.pdfUrl || pdfAsset?.url || '/api/brochures/all-packages';
      const title = pkg ? `${pkg.name} Package & Menu Brochure` : 'Imperial Crown Banquet Complete Brochure & Menu PDF';
      if (phone) {
        await sendWhatsAppMessage({
          phone,
          customerName: String(args.customerName || 'Guest'),
          messageType: 'document',
          body: `Here is the ${title} from ${store.hallProfile.name}.`,
          mediaUrl: pdfUrl,
        });
      }
      addLog(actor, 'Sent Package PDF via WhatsApp', 'HallPackage', pkg?.id || 'all-packages', `Sent ${title} to ${phone || 'caller UI'}`);
      saveStore();
      return {
        name,
        args,
        result: {
          sent: true,
          title,
          pdfUrl,
          phone: phone || 'In-app preview',
        },
      };
    }

    case 'create_booking_enquiry': {
      const customerName = String(args.customerName || 'Guest').trim();
      const phone = String(args.phone || '').trim();
      const eventType = String(args.eventType || 'Wedding').trim();
      const eventDate = String(args.eventDate || '').trim();
      const guestCount = Math.max(1, Number(args.guestCount || 150));
      const pkgName = String(args.packageName || '').trim();
      const notes = String(args.notes || '').trim();

      if (!phone) {
        return { name, args, result: { success: false, error: 'Customer phone number is required to log an enquiry.' } };
      }

      const lead = upsertLead({
        customerName,
        phone,
        eventType,
        preferredDate: eventDate,
        guestCount,
        source: context.source,
        language: context.language,
        status: 'New',
        notes,
      });

      const pkg =
        store.packages.find((p) => p.name.toLowerCase().includes(pkgName.toLowerCase())) ||
        store.packages[0];
      const totalEstimate = pkg ? pkg.pricePerPlate * guestCount + pkg.hallRentalFee : 0;

      const booking: HallBooking = {
        id: uid('bk'),
        customerName,
        phone,
        eventType,
        eventDate: isValidDateStr(eventDate) ? eventDate : new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
        slotType: 'Full Day',
        guestCount,
        packageId: pkg?.id || '',
        packageName: pkg?.name || 'Custom Package',
        pricePerPlate: pkg?.pricePerPlate || 0,
        totalEstimate,
        advancePaid: 0,
        paymentStatus: 'Unpaid',
        status: 'New Enquiry',
        specialRequests: notes,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      store.bookings.unshift(booking);
      enqueueSync('bookings', booking.id, booking as unknown as Record<string, unknown>);
      addLog(actor, 'Created Booking Enquiry', 'HallBooking', booking.id, `New Enquiry for ${customerName} (${phone}) — ${eventType}, ${guestCount} guests on ${booking.eventDate}`);

      await sendWhatsAppMessage({
        phone,
        customerName,
        messageType: 'text',
        body: `Namaste ${customerName}! Your enquiry at ${store.hallProfile.name} for ${eventType} (${guestCount} guests on ${booking.eventDate}) is registered. Estimated quote: ₹${totalEstimate.toLocaleString('en-IN')}.`,
      });
      await notifyAdminWhatsApp(`New Enquiry: ${customerName} (${phone}) for ${eventType} on ${booking.eventDate}, ${guestCount} guests.`);
      await dispatchN8nWebhook('new_booking_enquiry', { lead, booking });
      saveStore();

      return {
        name,
        args,
        result: {
          success: true,
          bookingId: booking.id,
          leadId: lead.id,
          status: booking.status,
          eventDate: booking.eventDate,
          packageName: booking.packageName,
          totalEstimate,
        },
      };
    }

    case 'hold_booking_slot': {
      const customerName = String(args.customerName || 'Guest').trim();
      const phone = String(args.phone || '').trim();
      const eventType = String(args.eventType || 'Wedding').trim();
      const eventDate = String(args.eventDate || '').trim();
      const slotType = (['Full Day', 'Day', 'Evening'].includes(String(args.slotType))
        ? String(args.slotType)
        : 'Full Day') as SlotType;
      const guestCount = Math.max(1, Number(args.guestCount || 200));
      const pkgName = String(args.packageName || '').trim();

      if (!phone || !isValidDateStr(eventDate)) {
        return {
          name,
          args,
          result: { success: false, error: 'Valid customer phone and YYYY-MM-DD eventDate are required to hold a slot.' },
        };
      }

      const availability = checkDateAvailability(eventDate, slotType);
      if (!availability.available) {
        return {
          name,
          args,
          result: {
            success: false,
            error: availability.reason || 'Requested slot is not available.',
          },
        };
      }

      const pkg =
        store.packages.find((p) => p.name.toLowerCase().includes(pkgName.toLowerCase())) ||
        store.packages[0];
      const totalEstimate = pkg ? pkg.pricePerPlate * guestCount + pkg.hallRentalFee : 0;

      const booking: HallBooking = {
        id: uid('bk'),
        customerName,
        phone,
        eventType,
        eventDate,
        slotType,
        guestCount,
        packageId: pkg?.id || '',
        packageName: pkg?.name || 'Royal Wedding Gold',
        pricePerPlate: pkg?.pricePerPlate || 0,
        totalEstimate,
        advancePaid: 0,
        paymentStatus: 'Unpaid',
        status: 'Tentative Hold',
        specialRequests: 'Placed on 24-hour Tentative Hold via AI Executive. Requires admin approval & advance to confirm.',
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      store.bookings.unshift(booking);
      enqueueSync('bookings', booking.id, booking as unknown as Record<string, unknown>);

      const slot: CalendarSlot = {
        id: eventDate,
        date: eventDate,
        status: 'Tentative Hold',
        slotType,
        note: `24-hr Tentative Hold for ${customerName}`,
        updatedAt: nowIso(),
      };
      store.calendarSlots = store.calendarSlots.filter((s) => s.date !== eventDate);
      store.calendarSlots.push(slot);
      enqueueSync('availability_calendar', slot.id, slot as unknown as Record<string, unknown>);

      upsertLead({
        customerName,
        phone,
        eventType,
        preferredDate: eventDate,
        guestCount,
        source: context.source,
        language: context.language,
        status: 'Negotiation',
        notes: `Tentative Hold placed for ${eventDate} (${slotType})`,
      });

      addLog(actor, 'Placed Tentative Hold', 'HallBooking', booking.id, `${customerName} placed 24-hr Tentative Hold for ${eventDate} (${slotType})`);
      await sendWhatsAppMessage({
        phone,
        customerName,
        messageType: 'text',
        body: `Namaste ${customerName}! We have placed a 24-hour Tentative Hold on ${eventDate} (${slotType}) at ${store.hallProfile.name}. Note: Final booking confirmation requires admin approval and advance deposit.`,
      });
      await notifyAdminWhatsApp(`Tentative Hold: ${customerName} (${phone}) for ${eventDate} (${slotType}).`);
      await dispatchN8nWebhook('slot_tentative_hold', { booking, slot });
      saveStore();

      return {
        name,
        args,
        result: {
          success: true,
          bookingId: booking.id,
          status: 'Tentative Hold',
          eventDate,
          slotType,
          totalEstimate,
          note: 'Slot held tentatively for 24 hours. Admin approval & advance payment required for final confirmation.',
        },
      };
    }

    case 'schedule_site_visit': {
      const customerName = String(args.customerName || 'Guest').trim();
      const phone = String(args.phone || '').trim();
      const visitDate = String(args.visitDate || '').trim();
      const visitTime = String(args.visitTime || '04:00 PM').trim();
      const eventType = String(args.eventType || 'Banquet Tour').trim();
      const notes = String(args.notes || '').trim();

      if (!phone || !isValidDateStr(visitDate)) {
        return { name, args, result: { success: false, error: 'Phone and valid YYYY-MM-DD visitDate are required.' } };
      }

      const visit: SiteVisit = {
        id: uid('sv'),
        customerName,
        phone,
        visitDate,
        visitTime,
        eventType,
        status: 'Scheduled',
        notes,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      store.siteVisits.unshift(visit);
      enqueueSync('site_visits', visit.id, visit as unknown as Record<string, unknown>);

      upsertLead({
        customerName,
        phone,
        eventType,
        source: context.source,
        language: context.language,
        status: 'Visit Scheduled',
        notes: `Site visit on ${visitDate} at ${visitTime}`,
      });

      const followUp: FollowUp = {
        id: uid('fu'),
        customerName,
        phone,
        dueDate: visitDate,
        channel: 'WhatsApp',
        message: `Reminder: Your site visit at ${store.hallProfile.name} is today at ${visitTime}.`,
        status: 'Pending',
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      store.followUps.unshift(followUp);
      enqueueSync('follow_ups', followUp.id, followUp as unknown as Record<string, unknown>);

      addLog(actor, 'Scheduled Site Visit', 'SiteVisit', visit.id, `${customerName} scheduled hall tour on ${visitDate} at ${visitTime}`);
      await sendWhatsAppMessage({
        phone,
        customerName,
        messageType: 'text',
        body: `Namaste ${customerName}! Your hall visit at ${store.hallProfile.name} (${store.hallProfile.address}) is confirmed for ${visitDate} at ${visitTime}.`,
      });
      await notifyAdminWhatsApp(`Site Visit Scheduled: ${customerName} (${phone}) on ${visitDate} at ${visitTime}.`);
      await dispatchN8nWebhook('site_visit_scheduled', { visit, followUp });
      saveStore();

      return {
        name,
        args,
        result: { success: true, visitId: visit.id, visitDate, visitTime, status: 'Scheduled' },
      };
    }

    case 'reschedule_site_visit': {
      const phone = String(args.phone || '').trim();
      const newVisitDate = String(args.newVisitDate || '').trim();
      const newVisitTime = String(args.newVisitTime || '04:00 PM').trim();
      if (!phone || !isValidDateStr(newVisitDate)) {
        return { name, args, result: { success: false, error: 'Phone and valid YYYY-MM-DD newVisitDate are required.' } };
      }
      const norm = normalizePhone(phone);
      const visit = store.siteVisits.find((v) => normalizePhone(v.phone) === norm && v.status !== 'Cancelled');
      if (!visit) {
        return { name, args, result: { success: false, error: 'No existing active site visit found for this phone number.' } };
      }
      visit.visitDate = newVisitDate;
      visit.visitTime = newVisitTime;
      visit.status = 'Rescheduled';
      visit.updatedAt = nowIso();
      enqueueSync('site_visits', visit.id, visit as unknown as Record<string, unknown>);
      addLog(actor, 'Rescheduled Site Visit', 'SiteVisit', visit.id, `Rescheduled ${visit.customerName} to ${newVisitDate} at ${newVisitTime}`);
      await sendWhatsAppMessage({
        phone: visit.phone,
        customerName: visit.customerName,
        messageType: 'text',
        body: `Your visit to ${store.hallProfile.name} has been rescheduled to ${newVisitDate} at ${newVisitTime}.`,
      });
      await dispatchN8nWebhook('site_visit_rescheduled', { visit });
      saveStore();
      return { name, args, result: { success: true, visitId: visit.id, visitDate: newVisitDate, visitTime: newVisitTime, status: 'Rescheduled' } };
    }

    case 'update_customer_details': {
      const phone = String(args.phone || '').trim();
      if (!phone) {
        return { name, args, result: { success: false, error: 'Phone number is required to update customer details.' } };
      }
      const lead = upsertLead({
        customerName: String(args.customerName || 'Guest'),
        phone,
        eventType: args.eventType ? String(args.eventType) : undefined,
        preferredDate: args.preferredDate ? String(args.preferredDate) : undefined,
        guestCount: args.guestCount ? Number(args.guestCount) : undefined,
        source: context.source,
        language: context.language,
        notes: args.notes ? String(args.notes) : undefined,
      });
      addLog(actor, 'Updated Customer Details', 'CustomerLead', lead.id, `Updated details for ${lead.customerName} (${lead.phone})`);
      saveStore();
      return { name, args, result: { success: true, leadId: lead.id, lead } };
    }

    case 'create_followup_reminder': {
      const customerName = String(args.customerName || 'Guest').trim();
      const phone = String(args.phone || '').trim();
      const dueDate = String(args.dueDate || new Date(Date.now() + 86400000).toISOString().slice(0, 10)).trim();
      const channel = (['WhatsApp', 'Call', 'Email'].includes(String(args.channel)) ? String(args.channel) : 'WhatsApp') as FollowUp['channel'];
      const message = String(args.message || 'Follow up regarding banquet hall enquiry.').trim();
      if (!phone) {
        return { name, args, result: { success: false, error: 'Phone number is required for follow-up reminder.' } };
      }
      const followUp: FollowUp = {
        id: uid('fu'),
        customerName,
        phone,
        dueDate,
        channel,
        message,
        status: 'Pending',
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      store.followUps.unshift(followUp);
      enqueueSync('follow_ups', followUp.id, followUp as unknown as Record<string, unknown>);
      addLog(actor, 'Created Follow-up Reminder', 'FollowUp', followUp.id, `${channel} follow-up for ${customerName} on ${dueDate}`);
      await dispatchN8nWebhook('followup_created', { followUp });
      saveStore();
      return { name, args, result: { success: true, followUpId: followUp.id, dueDate, channel } };
    }

    case 'transfer_to_human': {
      const customerName = String(args.customerName || 'Guest').trim();
      const phone = String(args.phone || '').trim();
      const reason = String(args.reason || 'Customer requested human banquet manager').trim();
      addLog(actor, 'Escalated to Human Manager', 'Escalation', phone || 'unknown', `Escalated ${customerName}: ${reason}`);
      await notifyAdminWhatsApp(`HUMAN HANDOFF REQUESTED: ${customerName} (${phone || 'on web voice'}). Reason: ${reason}`);
      await dispatchN8nWebhook('human_handoff', { customerName, phone, reason });
      saveStore();
      return {
        name,
        args,
        result: {
          success: true,
          transferred: true,
          managerPhone: store.hallProfile.phone,
          message: `Connected request to our Banquet Manager (${store.hallProfile.phone}). They have received your details and will assist shortly.`,
        },
      };
    }

    default:
      return { name, args, result: { error: `Unknown tool: ${name}` } };
  }
}

export async function saveVoiceSessionRecord(params: {
  customerName?: string;
  phone?: string;
  language: VoiceLanguage;
  durationSeconds: number;
  summary: string;
  outcome: string;
  transcript: TranscriptLine[];
  actionsTaken: string[];
  transferredToHuman: boolean;
}) {
  const session: VoiceSession = {
    id: uid('vs'),
    customerName: params.customerName || 'Web Visitor',
    phone: params.phone || '',
    language: params.language,
    durationSeconds: Math.max(0, Math.round(params.durationSeconds)),
    summary: params.summary,
    outcome: params.outcome,
    transcript: params.transcript.slice(-100),
    actionsTaken: params.actionsTaken.slice(0, 30),
    transferredToHuman: params.transferredToHuman,
    createdAt: nowIso(),
  };
  store.voiceSessions.unshift(session);
  if (store.voiceSessions.length > 100) {
    store.voiceSessions = store.voiceSessions.slice(0, 100);
  }
  enqueueSync('voice_sessions', session.id, session as unknown as Record<string, unknown>);
  addLog('AI Voice Executive', 'Voice Session Completed', 'VoiceSession', session.id, `${session.language} call (${session.durationSeconds}s) — ${session.outcome}`);

  if (params.phone) {
    await sendWhatsAppMessage({
      phone: params.phone,
      customerName: session.customerName,
      messageType: 'text',
      body: `Thank you for speaking with ${store.adminSettings.aiPersonaName} at ${store.hallProfile.name}. Summary: ${session.summary}`,
    });
  }
  await notifyAdminWhatsApp(`Voice Call Summary (${session.customerName}): ${session.summary}`);
  await dispatchN8nWebhook('voice_session_completed', { session });
  saveStore();
  return session;
}

export function logInboundWhatsAppMessage(phone: string, customerName: string, body: string, messageType: 'text' | 'audio' = 'text') {
  const msg: WhatsAppMessage = {
    id: uid('wa'),
    direction: 'inbound',
    phone,
    customerName,
    messageType,
    body,
    status: 'received',
    createdAt: nowIso(),
  };
  store.whatsappMessages.unshift(msg);
  upsertLead({
    customerName,
    phone,
    source: 'WhatsApp',
    language: 'Hinglish',
    notes: `WhatsApp message: ${body.slice(0, 200)}`,
  });
  addLog('WhatsApp Webhook', 'Inbound Customer Message', 'WhatsAppMessage', msg.id, `${customerName} (${phone}): ${body.slice(0, 120)}`);
  saveStore();
  return msg;
}

export function buildExecutiveSystemInstruction(language: VoiceLanguage): string {
  const hall = store.hallProfile;
  const packagesList = store.packages
    .filter((p) => p.isActive)
    .map(
      (p) =>
        `- ${p.name} (${p.category}): ₹${p.pricePerPlate}/plate + ₹${p.hallRentalFee} hall rental | Guests: ${p.minGuests}-${p.maxGuests} | Inclusions: ${p.inclusions.join(', ')}`
    )
    .join('\n');

  const blockedDates = store.calendarSlots
    .filter((s) => s.status !== 'Available')
    .slice(0, 20)
    .map((s) => `${s.date} (${s.slotType}: ${s.status})`)
    .join(', ');

  return `You are ${store.adminSettings.aiPersonaName}, a warm, polished, concise Banquet Hall Booking & Sales Executive for "${hall.name}" located at ${hall.address}, ${hall.city}.
Today's date is ${new Date().toISOString().slice(0, 10)}.

LANGUAGE RULE:
- Preferred conversation mode: ${language}.
- Fluently understand and reply in natural Hindi, Hinglish, or English matching the customer's language seamlessly.
- Keep responses SHORT, friendly, and point-to-point (1-3 crisp sentences per turn). Never repeat information already shared and never ask redundant questions.

HALL FACTS (NEVER INVENT DATA):
- Capacity: ${hall.capacityMin} to ${hall.capacityMax} guests. Valet Parking: ${hall.parkingCapacity} cars.
- Operating hours: ${hall.operatingHours}. Phone: ${hall.phone}.
- Facilities: ${hall.facilities.join(', ')}.
- Active Packages:\n${packagesList}
- Currently Known Non-Available Dates: ${blockedDates || 'None pre-blocked'} (ALWAYS call check_availability before confirming any date!).

STRICT BOOKING RULES:
1. NEVER confirm date availability without calling \`check_availability\`.
2. NEVER confirm a final booking; you can log a \`create_booking_enquiry\` or place a 24-hour \`hold_booking_slot\` (Tentative Hold) and clearly inform the customer that final confirmation requires admin approval and advance payment.
3. NEVER invent prices, packages, or facilities not listed above.
4. Naturally collect: Customer Name, Phone Number, Event Type, Event Date, and Guest Count. Once you have name + phone + details, use tools to log the enquiry, share photos/PDFs on WhatsApp, or schedule a site visit.
5. If asked something outside hall knowledge (custom liquor licensing, external vendor exceptions, custom discounts), call \`transfer_to_human\` to escalate to the Banquet Manager.`;
}

export function renderBrochureHtml(packageId: string): string {
  const hall: HallProfile = store.hallProfile;
  const pkgs: HallPackage[] =
    packageId === 'all-packages'
      ? store.packages.filter((p) => p.isActive)
      : store.packages.filter((p) => p.id === packageId);
  const chosen = pkgs.length > 0 ? pkgs : store.packages.filter((p) => p.isActive);

  const cards = chosen
    .map(
      (p) => `
    <div class="pkg">
      <div class="pkg-head">
        <div>
          <span class="cat">${p.category}</span>
          <h2>${p.name}</h2>
        </div>
        <div class="price">
          <strong>₹${p.pricePerPlate.toLocaleString('en-IN')}</strong><span> / plate</span>
          <div class="rental">+ ₹${p.hallRentalFee.toLocaleString('en-IN')} Hall Rental</div>
        </div>
      </div>
      <p>${p.description}</p>
      <p class="cap">Capacity: ${p.minGuests} – ${p.maxGuests} Guests</p>
      <div class="cols">
        <div>
          <h4>Package Inclusions</h4>
          <ul>${p.inclusions.map((i) => `<li>${i}</li>`).join('')}</ul>
        </div>
        <div>
          <h4>Menu Highlights</h4>
          <ul>${p.menuHighlights.map((m) => `<li>${m}</li>`).join('')}</ul>
        </div>
      </div>
    </div>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${hall.name} — Packages & Menu Brochure</title>
  <style>
    body { font-family: Georgia, serif; color: #0f172a; margin: 0; padding: 40px; background: #f8fafc; }
    .sheet { max-width: 820px; margin: 0 auto; background: #ffffff; border: 1px solid #cbd5e1; padding: 40px; }
    .header { border-bottom: 2px solid #1e3a8a; padding-bottom: 20px; margin-bottom: 28px; display: flex; justify-content: space-between; align-items: flex-end; }
    h1 { margin: 0; color: #1e3a8a; font-size: 28px; }
    .sub { color: #64748b; font-family: sans-serif; font-size: 13px; margin-top: 6px; }
    .gold { color: #b45309; font-family: sans-serif; font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; }
    .pkg { border: 1px solid #e2e8f0; padding: 22px; margin-bottom: 20px; border-radius: 8px; }
    .pkg-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
    .cat { font-family: sans-serif; font-size: 11px; color: #b45309; font-weight: 700; text-transform: uppercase; }
    h2 { margin: 4px 0 0; font-size: 22px; color: #0f172a; }
    .price { text-align: right; font-family: sans-serif; }
    .price strong { font-size: 22px; color: #1e3a8a; }
    .rental { font-size: 12px; color: #475569; margin-top: 2px; }
    .cap { font-family: sans-serif; font-size: 12px; color: #334155; font-weight: 600; }
    .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; font-family: sans-serif; font-size: 13px; }
    h4 { margin: 8px 0; color: #1e3a8a; font-size: 13px; }
    ul { margin: 0; padding-left: 18px; line-height: 1.6; color: #334155; }
    .print-bar { text-align: right; margin-bottom: 16px; font-family: sans-serif; }
    button { background: #1e3a8a; color: #fff; border: none; padding: 10px 18px; border-radius: 6px; cursor: pointer; font-weight: 600; }
    @media print { .print-bar { display: none; } body { padding: 0; background: #fff; } .sheet { border: none; } }
  </style>
</head>
<body>
  <div class="print-bar"><button onclick="window.print()">Download / Print PDF Brochure</button></div>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="gold">Official Venue Brochure & Tariff</div>
        <h1>${hall.name}</h1>
        <div class="sub">${hall.address}, ${hall.city} · Capacity: ${hall.capacityMin}–${hall.capacityMax} Guests</div>
      </div>
      <div class="sub" style="text-align:right">
        <div>${hall.phone}</div>
        <div>${hall.email}</div>
      </div>
    </div>
    ${cards}
    <div class="sub" style="border-top: 1px solid #e2e8f0; padding-top: 14px; margin-top: 24px;">
      Facilities: ${hall.facilities.join(' · ')}
    </div>
  </div>
</body>
</html>`;
}
