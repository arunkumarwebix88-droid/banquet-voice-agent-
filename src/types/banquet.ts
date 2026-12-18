export type VoiceLanguage = 'Hindi' | 'Hinglish' | 'English';
export type SlotType = 'Full Day' | 'Day' | 'Evening';
export type BookingStatus =
  | 'New Enquiry'
  | 'Tentative Hold'
  | 'Pending Advance'
  | 'Confirmed'
  | 'Cancelled';
export type PaymentStatus = 'Unpaid' | 'Partial Advance' | 'Paid in Full' | 'Refunded';
export type LeadStatus =
  | 'New'
  | 'Contacted'
  | 'Visit Scheduled'
  | 'Negotiation'
  | 'Converted'
  | 'Lost';
export type CalendarStatus = 'Available' | 'Tentative Hold' | 'Booked' | 'Blocked';
export type SiteVisitStatus = 'Scheduled' | 'Completed' | 'Rescheduled' | 'Cancelled';
export type FollowUpStatus = 'Pending' | 'Sent' | 'Completed' | 'Cancelled';

export interface HallProfile {
  id: string;
  name: string;
  tagline: string;
  address: string;
  city: string;
  phone: string;
  whatsappNumber: string;
  email: string;
  capacityMin: number;
  capacityMax: number;
  parkingCapacity: number;
  description: string;
  facilities: string[];
  operatingHours: string;
  updatedBy?: string;
  updatedAt: string;
}

export interface HallPackage {
  id: string;
  name: string;
  category: 'Wedding' | 'Reception' | 'Corporate' | 'Engagement' | 'Birthday' | 'All Events';
  pricePerPlate: number;
  hallRentalFee: number;
  minGuests: number;
  maxGuests: number;
  description: string;
  inclusions: string[];
  menuHighlights: string[];
  pdfUrl: string;
  isActive: boolean;
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  title: string;
  type: 'photo' | 'video' | 'pdf';
  category: string;
  url: string;
  caption: string;
  createdAt: string;
}

export interface CalendarSlot {
  id: string;
  date: string; // YYYY-MM-DD
  status: CalendarStatus;
  slotType: SlotType;
  note: string;
  updatedAt: string;
}

export interface CustomerLead {
  id: string;
  customerName: string;
  phone: string;
  email: string;
  eventType: string;
  preferredDate: string;
  guestCount: number;
  source: 'Voice Agent' | 'WhatsApp' | 'Direct Call' | 'Walk-in' | 'Website';
  language: VoiceLanguage;
  status: LeadStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface HallBooking {
  id: string;
  customerName: string;
  phone: string;
  eventType: string;
  eventDate: string;
  slotType: SlotType;
  guestCount: number;
  packageId: string;
  packageName: string;
  pricePerPlate: number;
  totalEstimate: number;
  advancePaid: number;
  paymentStatus: PaymentStatus;
  status: BookingStatus;
  specialRequests: string;
  createdAt: string;
  updatedAt: string;
}

export interface SiteVisit {
  id: string;
  customerName: string;
  phone: string;
  visitDate: string;
  visitTime: string;
  eventType: string;
  status: SiteVisitStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface TranscriptLine {
  speaker: 'customer' | 'agent';
  text: string;
  timestamp: string;
}

export interface VoiceSession {
  id: string;
  customerName: string;
  phone: string;
  language: VoiceLanguage;
  durationSeconds: number;
  summary: string;
  outcome: string;
  transcript: TranscriptLine[];
  actionsTaken: string[];
  transferredToHuman: boolean;
  createdAt: string;
}

export interface FollowUp {
  id: string;
  customerName: string;
  phone: string;
  dueDate: string;
  channel: 'WhatsApp' | 'Call' | 'Email';
  message: string;
  status: FollowUpStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLog {
  id: string;
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface WhatsAppMessage {
  id: string;
  direction: 'inbound' | 'outbound';
  phone: string;
  customerName: string;
  messageType: 'text' | 'image' | 'document' | 'audio';
  body: string;
  mediaUrl?: string;
  status: 'delivered' | 'queued' | 'received' | 'failed';
  createdAt: string;
}

export interface AdminSettings {
  id: string;
  whatsappDisplayNumber: string;
  n8nWebhookUrl: string;
  aiPersonaName: string;
  aiVoiceName: string;
  defaultLanguage: VoiceLanguage;
  autoSendBrochure: boolean;
  notifyAdminOnEnquiry: boolean;
  updatedAt: string;
}

export interface BanquetSnapshot {
  hallProfile: HallProfile;
  packages: HallPackage[];
  mediaLibrary: MediaAsset[];
  calendarSlots: CalendarSlot[];
  leads: CustomerLead[];
  bookings: HallBooking[];
  siteVisits: SiteVisit[];
  voiceSessions: VoiceSession[];
  followUps: FollowUp[];
  activityLogs: ActivityLog[];
  whatsappMessages: WhatsAppMessage[];
  adminSettings: AdminSettings;
}
