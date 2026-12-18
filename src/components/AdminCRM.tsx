import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  Calendar,
  CalendarCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  FolderOpen,
  LogOut,
  Menu,
  MessageCircle,
  Mic,
  Package,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useFirebase } from './FirebaseContext.tsx';
import { AdminCatalogPanel } from './AdminCatalogPanel.tsx';
import { AdminAutomationPanel } from './AdminAutomationPanel.tsx';
import type {
  BookingStatus,
  CalendarStatus,
  CustomerLead,
  HallBooking,
  LeadStatus,
  PaymentStatus,
  SiteVisitStatus,
  SlotType,
} from '../types/banquet.ts';

type AdminTab =
  | 'overview'
  | 'bookings'
  | 'calendar'
  | 'leads'
  | 'voice'
  | 'visits'
  | 'hall'
  | 'packages'
  | 'media'
  | 'automation'
  | 'logs'
  | 'settings';

const NAV_ITEMS: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: '01. Dashboard', icon: BarChart3 },
  { id: 'bookings', label: '02. Bookings', icon: FileSpreadsheet },
  { id: 'calendar', label: '03. Calendar', icon: Calendar },
  { id: 'leads', label: '04. Leads & CRM', icon: Users },
  { id: 'voice', label: '05. Voice History', icon: Mic },
  { id: 'visits', label: '06. Visits & Follow-ups', icon: CalendarCheck },
  { id: 'hall', label: '07. Hall Info', icon: Building2 },
  { id: 'packages', label: '08. Packages', icon: Package },
  { id: 'media', label: '09. Photos & PDFs', icon: FolderOpen },
  { id: 'automation', label: '10. WhatsApp & n8n', icon: MessageCircle },
  { id: 'logs', label: '11. Activity Logs', icon: Activity },
  { id: 'settings', label: '12. Settings', icon: Settings },
];

export function AdminCRM() {
  const {
    user,
    authReady,
    isAdmin,
    syncing,
    snapshot,
    signInAdmin,
    signOutAdmin,
    refreshAdminData,
    saveBooking,
    saveCalendarSlot,
    removeCalendarSlot,
    saveLead,
    saveSiteVisit,
    saveFollowUp,
    getIdToken,
  } = useFirebase();

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [authError, setAuthError] = useState('');

  // Bookings state
  const [bookingFilter, setBookingFilter] = useState<'All' | BookingStatus>('All');
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingConflictErr, setBookingConflictErr] = useState('');
  const [showNewBooking, setShowNewBooking] = useState(false);
  const [newBk, setNewBk] = useState({
    customerName: '',
    phone: '',
    eventType: 'Wedding',
    eventDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    slotType: 'Full Day' as SlotType,
    guestCount: 250,
    packageId: snapshot.packages[0]?.id || '',
    advancePaid: 0,
  });

  // Calendar state
  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [calStatusInput, setCalStatusInput] = useState<CalendarStatus>('Blocked');
  const [calSlotInput, setCalSlotInput] = useState<SlotType>('Full Day');
  const [calNoteInput, setCalNoteInput] = useState('');

  // Leads state
  const [leadSearch, setLeadSearch] = useState('');
  const [showNewLead, setShowNewLead] = useState(false);
  const [newLead, setNewLead] = useState({
    customerName: '',
    phone: '',
    eventType: 'Wedding',
    preferredDate: '',
    guestCount: 200,
    notes: '',
  });

  // Voice Transcript expansion
  const [expandedVoiceId, setExpandedVoiceId] = useState<string | null>(null);
  const [reminderStatus, setReminderStatus] = useState('');

  const kpis = useMemo(() => {
    const confirmedRev = snapshot.bookings
      .filter((b) => b.status === 'Confirmed')
      .reduce((sum, b) => sum + b.totalEstimate, 0);
    const advanceCollected = snapshot.bookings
      .filter((b) => b.status !== 'Cancelled')
      .reduce((sum, b) => sum + b.advancePaid, 0);
    const pendingFollowUps = snapshot.followUps.filter((f) => f.status === 'Pending').length;
    const activeVisits = snapshot.siteVisits.filter(
      (v) => v.status === 'Scheduled' || v.status === 'Rescheduled'
    ).length;
    return { confirmedRev, advanceCollected, pendingFollowUps, activeVisits };
  }, [snapshot]);

  const filteredBookings = useMemo(() => {
    return snapshot.bookings.filter((b) => {
      if (bookingFilter !== 'All' && b.status !== bookingFilter) return false;
      if (bookingSearch.trim()) {
        const q = bookingSearch.toLowerCase();
        return (
          b.customerName.toLowerCase().includes(q) ||
          b.phone.toLowerCase().includes(q) ||
          b.eventDate.includes(q)
        );
      }
      return true;
    });
  }, [snapshot.bookings, bookingFilter, bookingSearch]);

  const filteredLeads = useMemo(() => {
    if (!leadSearch.trim()) return snapshot.leads;
    const q = leadSearch.toLowerCase();
    return snapshot.leads.filter(
      (l) =>
        l.customerName.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        l.eventType.toLowerCase().includes(q)
    );
  }, [snapshot.leads, leadSearch]);

  // Calendar grid computation
  const calendarDays = useMemo(() => {
    const year = calMonth.getFullYear();
    const month = calMonth.getMonth();
    const firstDayIdx = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateKey: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < firstDayIdx; i++) cells.push({ dateKey: null, dayNum: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ dateKey: `${year}-${mm}-${dd}`, dayNum: d });
    }
    return cells;
  }, [calMonth]);

  const getDateState = (dateKey: string) => {
    const cal = snapshot.calendarSlots.find((s) => s.date === dateKey);
    const bk = snapshot.bookings.find(
      (b) => b.eventDate === dateKey && b.status !== 'Cancelled' && b.status !== 'New Enquiry'
    );
    if (bk) {
      return {
        status: bk.status === 'Confirmed' ? ('Booked' as const) : ('Tentative Hold' as const),
        label: `${bk.status}: ${bk.customerName}`,
        slotType: bk.slotType,
      };
    }
    if (cal) {
      return { status: cal.status, label: cal.note || cal.status, slotType: cal.slotType };
    }
    return { status: 'Available' as const, label: 'Open for Booking', slotType: 'Full Day' as const };
  };

  const hasBookingConflict = (
    eventDate: string,
    slotType: SlotType,
    excludeBookingId?: string
  ): string | null => {
    const blocked = snapshot.calendarSlots.find(
      (s) =>
        s.date === eventDate &&
        s.status === 'Blocked' &&
        (s.slotType === 'Full Day' || slotType === 'Full Day' || s.slotType === slotType)
    );
    if (blocked) return `Date ${eventDate} is manually Blocked (${blocked.note || 'Maintenance'}).`;

    const conflict = snapshot.bookings.find(
      (b) =>
        b.id !== excludeBookingId &&
        b.eventDate === eventDate &&
        (b.status === 'Confirmed' || b.status === 'Pending Advance' || b.status === 'Tentative Hold') &&
        (b.slotType === 'Full Day' || slotType === 'Full Day' || b.slotType === slotType)
    );
    if (conflict) {
      return `Double-booking prevented: ${eventDate} (${conflict.slotType}) is already ${conflict.status} for ${conflict.customerName}.`;
    }
    return null;
  };

  const handleBookingStatusChange = async (booking: HallBooking, nextStatus: BookingStatus) => {
    setBookingConflictErr('');
    if (nextStatus === 'Confirmed' || nextStatus === 'Pending Advance' || nextStatus === 'Tentative Hold') {
      const err = hasBookingConflict(booking.eventDate, booking.slotType, booking.id);
      if (err) {
        setBookingConflictErr(err);
        return;
      }
    }
    await saveBooking({ ...booking, status: nextStatus });
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookingConflictErr('');
    const err = hasBookingConflict(newBk.eventDate, newBk.slotType);
    if (err) {
      setBookingConflictErr(err);
      return;
    }
    const pkg = snapshot.packages.find((p) => p.id === newBk.packageId) || snapshot.packages[0];
    const totalEstimate = pkg ? pkg.pricePerPlate * newBk.guestCount + pkg.hallRentalFee : 0;
    const payStatus: PaymentStatus =
      newBk.advancePaid >= totalEstimate && totalEstimate > 0
        ? 'Paid in Full'
        : newBk.advancePaid > 0
        ? 'Partial Advance'
        : 'Unpaid';

    const booking: HallBooking = {
      id: `bk-${Date.now().toString(36)}`,
      customerName: newBk.customerName.trim(),
      phone: newBk.phone.trim(),
      eventType: newBk.eventType,
      eventDate: newBk.eventDate,
      slotType: newBk.slotType,
      guestCount: newBk.guestCount,
      packageId: pkg?.id || '',
      packageName: pkg?.name || 'Custom',
      pricePerPlate: pkg?.pricePerPlate || 0,
      totalEstimate,
      advancePaid: newBk.advancePaid,
      paymentStatus: payStatus,
      status: newBk.advancePaid > 0 ? 'Confirmed' : 'Tentative Hold',
      specialRequests: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await saveBooking(booking, true);
    setShowNewBooking(false);
    setNewBk((prev) => ({ ...prev, customerName: '', phone: '' }));
  };

  const handleAddLead = async (e: React.FormEvent) => {
    e.preventDefault();
    const lead: CustomerLead = {
      id: `lead-${Date.now().toString(36)}`,
      customerName: newLead.customerName.trim(),
      phone: newLead.phone.trim(),
      email: '',
      eventType: newLead.eventType,
      preferredDate: newLead.preferredDate,
      guestCount: newLead.guestCount,
      source: 'Direct Call',
      language: 'Hinglish',
      status: 'New',
      notes: newLead.notes,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await saveLead(lead, true);
    setShowNewLead(false);
    setNewLead({ customerName: '', phone: '', eventType: 'Wedding', preferredDate: '', guestCount: 200, notes: '' });
  };

  const handleSendFollowUpWhatsApp = async (fuId: string, phone: string, name: string, message: string) => {
    setReminderStatus('Sending...');
    try {
      const token = await getIdToken();
      await fetch('/api/admin/whatsapp/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ phone, customerName: name, messageType: 'text', body: message }),
      });
      const target = snapshot.followUps.find((f) => f.id === fuId);
      if (target) {
        await saveFollowUp({ ...target, status: 'Sent' });
      }
      setReminderStatus(`Reminder sent to ${name}.`);
    } catch {
      setReminderStatus('Unable to dispatch WhatsApp reminder.');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center text-sm text-slate-500">
        Verifying administrator session...
      </div>
    );
  }

  if (!user || !isAdmin) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center px-4 py-12 bg-slate-50">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 space-y-5">
          <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-900">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-amber-700 mb-1">Protected Banquet CRM</p>
            <h1 className="font-display text-3xl font-semibold text-slate-900">
              Admin Panel Sign In
            </h1>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Sign in with your verified Google Admin account (<span className="font-medium text-slate-900">arunkumarwebix88@gmail.com</span>) to manage bookings, availability, packages, voice transcripts, and WhatsApp automations.
            </p>
          </div>
          {user && !isAdmin && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Signed in as {user.email}, which is not authorized as an Admin for this venue.
            </div>
          )}
          {authError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {authError}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={async () => {
                setAuthError('');
                try {
                  await signInAdmin();
                } catch (err) {
                  setAuthError(err instanceof Error ? err.message : 'Google sign-in failed');
                }
              }}
              className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold transition-colors"
            >
              Sign in with Google
            </button>
            {user && (
              <button
                type="button"
                onClick={() => void signOutAdmin()}
                className="w-full px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Switch Account
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab);

  return (
    <div className="min-h-[calc(100vh-65px)] bg-slate-50 flex">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-white border-r border-slate-200 p-4 justify-between">
        <div className="space-y-1">
          <div className="px-3 py-2 mb-2">
            <p className="text-xs font-medium text-amber-700">Single-Venue CRM</p>
            <p className="text-sm font-semibold text-slate-900 truncate">{snapshot.hallProfile.name}</p>
          </div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="pt-4 border-t border-slate-200 space-y-2">
          <div className="px-3 text-xs text-slate-500 truncate">{user.email}</div>
          <button
            type="button"
            onClick={() => void signOutAdmin()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileNavOpen(false)} />
          <div className="relative w-64 bg-white h-full p-4 flex flex-col justify-between z-10 overflow-y-auto">
            <div className="space-y-1">
              <div className="flex items-center justify-between px-2 pb-3 mb-2 border-b border-slate-100">
                <span className="text-sm font-semibold text-slate-900">CRM Menu</span>
                <button type="button" onClick={() => setMobileNavOpen(false)}>
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium ${
                      activeTab === item.id ? 'bg-blue-900 text-white' : 'text-slate-700'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => void signOutAdmin()}
              className="mt-4 flex items-center gap-2 px-3 py-2 text-xs text-slate-600"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* CRM Sub-Header */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs sm:text-sm text-slate-500 truncate">
              <span>Admin CRM</span>
              <span className="mx-2">/</span>
              <span className="font-semibold text-slate-900">{activeNav?.label}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={() => void refreshAdminData()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync Firestore'}</span>
          </button>
        </div>

        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* 01. DASHBOARD OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500 mb-1">Confirmed Revenue</p>
                  <p className="text-2xl font-bold text-blue-900 tabular-nums">
                    ₹{kpis.confirmedRev.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 tabular-nums">
                    Advance collected: ₹{kpis.advanceCollected.toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500 mb-1">Active Leads</p>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">
                    {snapshot.leads.length}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 tabular-nums">
                    {snapshot.bookings.filter((b) => b.status === 'Tentative Hold').length} tentative holds
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500 mb-1">Voice AI Calls</p>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">
                    {snapshot.voiceSessions.length}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 tabular-nums">
                    {snapshot.whatsappMessages.length} WhatsApp logs
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500 mb-1">Site Visits & Follow-ups</p>
                  <p className="text-2xl font-bold text-amber-700 tabular-nums">
                    {kpis.activeVisits} Visits
                  </p>
                  <p className="text-xs text-slate-500 mt-1 tabular-nums">
                    {kpis.pendingFollowUps} pending reminders
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-semibold text-slate-900">Recent AI Voice Executive Calls</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('voice')}
                      className="text-xs font-medium text-blue-900 hover:underline"
                    >
                      View All
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {snapshot.voiceSessions.slice(0, 4).map((vs) => (
                      <div key={vs.id} className="py-3 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900">
                            {vs.customerName} {vs.phone ? `· ${vs.phone}` : ''}
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            {vs.language} · {vs.durationSeconds}s
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 line-clamp-2">{vs.summary}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-semibold text-slate-900">Upcoming Bookings & Holds</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('bookings')}
                      className="text-xs font-medium text-blue-900 hover:underline"
                    >
                      Manage Bookings
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {snapshot.bookings.slice(0, 5).map((bk) => (
                      <div key={bk.id} className="py-3 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {bk.customerName} · {bk.eventType}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {bk.eventDate} ({bk.slotType}) · {bk.guestCount} guests
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-semibold text-blue-900">{bk.status}</p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            ₹{bk.totalEstimate.toLocaleString('en-IN')}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 02. BOOKINGS & PAYMENTS */}
          {activeTab === 'bookings' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                  {(['All', 'New Enquiry', 'Tentative Hold', 'Pending Advance', 'Confirmed', 'Cancelled'] as const).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setBookingFilter(st)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          bookingFilter === st
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st}
                      </button>
                    )
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={bookingSearch}
                      onChange={(e) => setBookingSearch(e.target.value)}
                      placeholder="Search name, phone, date..."
                      className="pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg w-52"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewBooking((s) => !s)}
                    className="px-3.5 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Booking</span>
                  </button>
                </div>
              </div>

              {bookingConflictErr && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 font-medium">
                  {bookingConflictErr}
                </div>
              )}

              {showNewBooking && (
                <form
                  onSubmit={handleCreateBooking}
                  className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3"
                >
                  <input
                    type="text"
                    placeholder="Customer Name"
                    value={newBk.customerName}
                    onChange={(e) => setNewBk((b) => ({ ...b, customerName: e.target.value }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Phone (+91...)"
                    value={newBk.phone}
                    onChange={(e) => setNewBk((b) => ({ ...b, phone: e.target.value }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                    required
                  />
                  <input
                    type="date"
                    value={newBk.eventDate}
                    onChange={(e) => setNewBk((b) => ({ ...b, eventDate: e.target.value }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                    required
                  />
                  <select
                    value={newBk.slotType}
                    onChange={(e) => setNewBk((b) => ({ ...b, slotType: e.target.value as SlotType }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                  >
                    <option value="Full Day">Full Day</option>
                    <option value="Day">Day Slot</option>
                    <option value="Evening">Evening Slot</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Event Type"
                    value={newBk.eventType}
                    onChange={(e) => setNewBk((b) => ({ ...b, eventType: e.target.value }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                  />
                  <input
                    type="number"
                    placeholder="Guest Count"
                    value={newBk.guestCount}
                    onChange={(e) => setNewBk((b) => ({ ...b, guestCount: Number(e.target.value) }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                  />
                  <select
                    value={newBk.packageId}
                    onChange={(e) => setNewBk((b) => ({ ...b, packageId: e.target.value }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                  >
                    {snapshot.packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (₹{p.pricePerPlate})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    placeholder="Advance Paid (₹)"
                    value={newBk.advancePaid}
                    onChange={(e) => setNewBk((b) => ({ ...b, advancePaid: Number(e.target.value) }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                  />
                  <div className="sm:col-span-4 flex items-center gap-2">
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-blue-900 text-white text-xs font-semibold"
                    >
                      Save Booking
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewBooking(false)}
                      className="px-4 py-2 rounded-lg border border-slate-200 text-xs text-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Event & Date</th>
                      <th className="py-3 px-4">Package & Guests</th>
                      <th className="py-3 px-4 text-right">Estimate / Advance</th>
                      <th className="py-3 px-4">Status & Payment</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredBookings.map((bk) => (
                      <tr key={bk.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{bk.customerName}</div>
                          <div className="text-xs text-slate-500 tabular-nums">{bk.phone}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-900">{bk.eventType}</div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {bk.eventDate} · {bk.slotType}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-900">{bk.packageName}</div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {bk.guestCount} guests
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          <div className="font-semibold text-slate-900">
                            ₹{bk.totalEstimate.toLocaleString('en-IN')}
                          </div>
                          <div className="text-xs text-slate-500">
                            Paid: ₹{bk.advancePaid.toLocaleString('en-IN')}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={bk.status}
                            onChange={(e) =>
                              void handleBookingStatusChange(bk, e.target.value as BookingStatus)
                            }
                            className="text-xs font-medium border border-slate-200 rounded-md px-2 py-1 bg-white mb-1 block"
                          >
                            <option value="New Enquiry">New Enquiry</option>
                            <option value="Tentative Hold">Tentative Hold</option>
                            <option value="Pending Advance">Pending Advance</option>
                            <option value="Confirmed">Confirmed</option>
                            <option value="Cancelled">Cancelled</option>
                          </select>
                          <div className="text-[11px] text-slate-500">{bk.paymentStatus}</div>
                        </td>
                        <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                          {bk.status !== 'Confirmed' && bk.status !== 'Cancelled' && (
                            <button
                              type="button"
                              onClick={() =>
                                void saveBooking({
                                  ...bk,
                                  advancePaid: Math.max(bk.advancePaid, Math.round(bk.totalEstimate * 0.3)),
                                  paymentStatus: 'Partial Advance',
                                  status: 'Confirmed',
                                })
                              }
                              className="px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium"
                            >
                              Approve & Confirm
                            </button>
                          )}
                          {bk.status !== 'Cancelled' && (
                            <button
                              type="button"
                              onClick={() => void handleBookingStatusChange(bk, 'Cancelled')}
                              className="px-2.5 py-1 rounded-md border border-slate-200 hover:bg-red-50 text-xs text-red-700"
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 03. AVAILABILITY CALENDAR */}
          {activeTab === 'calendar' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-6">
                <div className="flex items-center justify-between mb-5">
                  <h2 className="text-lg font-semibold text-slate-900">
                    {calMonth.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCalMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
                      }
                      className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50"
                      aria-label="Previous month"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCalMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
                      }
                      className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50"
                      aria-label="Next month"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-2 text-center text-xs font-medium text-slate-500 mb-2">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                    <div key={d}>{d}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-2">
                  {calendarDays.map((cell, idx) => {
                    if (!cell.dateKey) return <div key={`empty-${idx}`} />;
                    const state = getDateState(cell.dateKey);
                    const isSelected = selectedDate === cell.dateKey;
                    const colorClass =
                      state.status === 'Booked'
                        ? 'bg-blue-900 text-white border-blue-900'
                        : state.status === 'Tentative Hold'
                        ? 'bg-amber-50 text-amber-900 border-amber-300'
                        : state.status === 'Blocked'
                        ? 'bg-slate-200 text-slate-700 border-slate-300'
                        : 'bg-white text-slate-900 border-slate-200 hover:border-blue-400';
                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        onClick={() => setSelectedDate(cell.dateKey!)}
                        className={`p-2 min-h-[64px] rounded-xl border text-left flex flex-col justify-between transition-colors ${colorClass} ${
                          isSelected ? 'ring-2 ring-blue-600 ring-offset-1' : ''
                        }`}
                      >
                        <span className="text-xs font-semibold tabular-nums">{cell.dayNum}</span>
                        <span className="text-[10px] leading-tight truncate">{state.status}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div>
                  <p className="text-xs font-medium text-amber-700">Date Controls</p>
                  <h3 className="text-lg font-semibold text-slate-900 tabular-nums">{selectedDate}</h3>
                  <p className="text-xs text-slate-600 mt-1">{getDateState(selectedDate).label}</p>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (calStatusInput === 'Available') {
                      await removeCalendarSlot(selectedDate);
                    } else {
                      await saveCalendarSlot({
                        id: selectedDate,
                        date: selectedDate,
                        status: calStatusInput,
                        slotType: calSlotInput,
                        note: calNoteInput,
                        updatedAt: new Date().toISOString(),
                      });
                    }
                    setCalNoteInput('');
                  }}
                  className="space-y-3 pt-3 border-t border-slate-100"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Set Status</label>
                    <select
                      value={calStatusInput}
                      onChange={(e) => setCalStatusInput(e.target.value as CalendarStatus)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                    >
                      <option value="Available">Available (Unblock)</option>
                      <option value="Blocked">Blocked (Maintenance / Private)</option>
                      <option value="Tentative Hold">Tentative Hold</option>
                      <option value="Booked">Booked</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Slot</label>
                    <select
                      value={calSlotInput}
                      onChange={(e) => setCalSlotInput(e.target.value as SlotType)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                    >
                      <option value="Full Day">Full Day</option>
                      <option value="Day">Day Slot</option>
                      <option value="Evening">Evening Slot</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Note</label>
                    <input
                      type="text"
                      value={calNoteInput}
                      onChange={(e) => setCalNoteInput(e.target.value)}
                      placeholder="Optional note..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full px-4 py-2.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold"
                  >
                    Update Date Status
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* 04. LEADS & CUSTOMERS */}
          {activeTab === 'leads' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={leadSearch}
                    onChange={(e) => setLeadSearch(e.target.value)}
                    placeholder="Filter leads by name or phone..."
                    className="pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg w-64"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewLead((s) => !s)}
                  className="px-3.5 py-2 rounded-lg bg-blue-900 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Lead</span>
                </button>
              </div>

              {showNewLead && (
                <form
                  onSubmit={handleAddLead}
                  className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
                >
                  <input
                    type="text"
                    placeholder="Customer Name"
                    value={newLead.customerName}
                    onChange={(e) => setNewLead((l) => ({ ...l, customerName: e.target.value }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Phone (+91...)"
                    value={newLead.phone}
                    onChange={(e) => setNewLead((l) => ({ ...l, phone: e.target.value }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Event Type"
                    value={newLead.eventType}
                    onChange={(e) => setNewLead((l) => ({ ...l, eventType: e.target.value }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                  />
                  <input
                    type="date"
                    value={newLead.preferredDate}
                    onChange={(e) => setNewLead((l) => ({ ...l, preferredDate: e.target.value }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                  />
                  <input
                    type="number"
                    placeholder="Guests"
                    value={newLead.guestCount}
                    onChange={(e) => setNewLead((l) => ({ ...l, guestCount: Number(e.target.value) }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                  />
                  <input
                    type="text"
                    placeholder="Notes"
                    value={newLead.notes}
                    onChange={(e) => setNewLead((l) => ({ ...l, notes: e.target.value }))}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                  />
                  <div className="sm:col-span-3 flex gap-2">
                    <button type="submit" className="px-4 py-2 rounded-lg bg-blue-900 text-white text-xs font-semibold">
                      Save Lead
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNewLead(false)}
                      className="px-4 py-2 rounded-lg border border-slate-200 text-xs text-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Event & Date</th>
                      <th className="py-3 px-4">Source / Language</th>
                      <th className="py-3 px-4">Notes</th>
                      <th className="py-3 px-4">Stage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredLeads.map((lead) => (
                      <tr key={lead.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{lead.customerName}</div>
                          <div className="text-xs text-slate-500 tabular-nums">{lead.phone}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 tabular-nums">
                          <div>{lead.eventType} · {lead.guestCount} guests</div>
                          <div className="text-slate-500">{lead.preferredDate || 'Date flexible'}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {lead.source} · {lead.language}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate">
                          {lead.notes || '—'}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={lead.status}
                            onChange={(e) =>
                              void saveLead({ ...lead, status: e.target.value as LeadStatus })
                            }
                            className="text-xs border border-slate-200 rounded-md px-2 py-1 bg-white"
                          >
                            <option value="New">New</option>
                            <option value="Contacted">Contacted</option>
                            <option value="Visit Scheduled">Visit Scheduled</option>
                            <option value="Negotiation">Negotiation</option>
                            <option value="Converted">Converted</option>
                            <option value="Lost">Lost</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 05. VOICE CONVERSATION HISTORY */}
          {activeTab === 'voice' && (
            <div className="space-y-4">
              {snapshot.voiceSessions.map((vs) => {
                const isOpen = expandedVoiceId === vs.id;
                return (
                  <div key={vs.id} className="bg-white border border-slate-200 rounded-2xl p-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {vs.language} · {vs.durationSeconds}s · {vs.outcome}
                          {vs.transferredToHuman ? ' · Escalated to Human' : ''}
                        </p>
                        <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                          {vs.customerName} {vs.phone ? `(${vs.phone})` : ''}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedVoiceId(isOpen ? null : vs.id)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
                      >
                        {isOpen ? 'Hide Transcript' : 'View Transcript & Actions'}
                      </button>
                    </div>
                    <p className="text-sm text-slate-600 mt-2">{vs.summary}</p>
                    {vs.actionsTaken.length > 0 && (
                      <p className="text-xs text-blue-900 mt-2">
                        Actions Executed: {vs.actionsTaken.join(' · ')}
                      </p>
                    )}

                    {isOpen && (
                      <div className="mt-4 pt-4 border-t border-slate-100 space-y-2">
                        {vs.transcript.map((t, i) => (
                          <div key={i} className="text-xs">
                            <span className="font-mono text-slate-400 mr-2 tabular-nums">[{t.timestamp}]</span>
                            <span className="font-semibold text-slate-900 mr-1.5">
                              {t.speaker === 'customer' ? 'Customer:' : 'AI Executive:'}
                            </span>
                            <span className="text-slate-700">{t.text}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 06. SITE VISITS & FOLLOW-UPS */}
          {activeTab === 'visits' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">Site Visit Appointments</h2>
                <div className="divide-y divide-slate-100">
                  {snapshot.siteVisits.map((sv) => (
                    <div key={sv.id} className="py-3.5 flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-slate-900">{sv.customerName}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {sv.phone} · {sv.visitDate} at {sv.visitTime}
                        </p>
                        {sv.notes && <p className="text-xs text-slate-600 mt-1">{sv.notes}</p>}
                      </div>
                      <select
                        value={sv.status}
                        onChange={(e) =>
                          void saveSiteVisit({ ...sv, status: e.target.value as SiteVisitStatus })
                        }
                        className="text-xs border border-slate-200 rounded-md px-2 py-1 bg-white"
                      >
                        <option value="Scheduled">Scheduled</option>
                        <option value="Completed">Completed</option>
                        <option value="Rescheduled">Rescheduled</option>
                        <option value="Cancelled">Cancelled</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">Follow-up Reminders</h2>
                  {reminderStatus && <span className="text-xs text-emerald-700">{reminderStatus}</span>}
                </div>
                <div className="divide-y divide-slate-100">
                  {snapshot.followUps.map((fu) => (
                    <div key={fu.id} className="py-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900">
                          {fu.customerName} · {fu.phone}
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          Due {fu.dueDate} · {fu.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{fu.message}</p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleSendFollowUpWhatsApp(fu.id, fu.phone, fu.customerName, fu.message)
                          }
                          className="px-3 py-1 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium"
                        >
                          Send WhatsApp Reminder
                        </button>
                        {fu.status !== 'Completed' && (
                          <button
                            type="button"
                            onClick={() => void saveFollowUp({ ...fu, status: 'Completed' })}
                            className="px-3 py-1 rounded-md border border-slate-200 text-xs text-slate-700 inline-flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" />
                            <span>Mark Done</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 07, 08, 09. HALL INFO, PACKAGES, MEDIA */}
          {activeTab === 'hall' && <AdminCatalogPanel tab="hall" />}
          {activeTab === 'packages' && <AdminCatalogPanel tab="packages" />}
          {activeTab === 'media' && <AdminCatalogPanel tab="media" />}

          {/* 10. WHATSAPP & N8N AUTOMATION */}
          {activeTab === 'automation' && <AdminAutomationPanel mode="automation" />}

          {/* 11. ACTIVITY LOGS */}
          {activeTab === 'logs' && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">Complete Activity Audit Log</h2>
              </div>
              <div className="divide-y divide-slate-100">
                {snapshot.activityLogs.map((log) => (
                  <div key={log.id} className="px-6 py-3.5 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-xs text-slate-500">
                        <span className="font-semibold text-slate-900">{log.actor}</span> · {log.action} ·{' '}
                        {log.entityType}
                      </div>
                      <p className="text-sm text-slate-700 mt-0.5">{log.details}</p>
                    </div>
                    <div className="text-xs text-slate-400 tabular-nums shrink-0 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>{new Date(log.createdAt).toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 12. SETTINGS */}
          {activeTab === 'settings' && <AdminAutomationPanel mode="settings" />}
        </div>
      </div>
    </div>
  );
}
