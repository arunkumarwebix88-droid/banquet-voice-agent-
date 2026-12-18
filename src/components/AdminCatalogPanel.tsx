import React, { useState } from 'react';
import { FileText, Plus, Trash2 } from 'lucide-react';
import { useFirebase } from './FirebaseContext.tsx';
import type { HallPackage, HallProfile, MediaAsset } from '../types/banquet.ts';

export function AdminCatalogPanel({ tab }: { tab: 'hall' | 'packages' | 'media' }) {
  const {
    snapshot,
    saveHallProfile,
    savePackage,
    removePackage,
    saveMediaAsset,
    removeMediaAsset,
  } = useFirebase();

  const [hallForm, setHallForm] = useState<HallProfile>(snapshot.hallProfile);
  const [facilityInput, setFacilityInput] = useState('');
  const [hallSaving, setHallSaving] = useState(false);
  const [hallSavedMsg, setHallSavedMsg] = useState('');

  // Package creation/editing state
  const [pkgForm, setPkgForm] = useState<HallPackage>({
    id: '',
    name: '',
    category: 'Wedding',
    pricePerPlate: 1800,
    hallRentalFee: 85000,
    minGuests: 150,
    maxGuests: 600,
    description: '',
    inclusions: ['Grand Ballroom Access', 'Standard Floral Stage'],
    menuHighlights: ['2 Welcome Drinks', '4 Starters', '6 Main Courses'],
    pdfUrl: '/api/brochures/all-packages',
    isActive: true,
    updatedAt: '',
  });
  const [incText, setIncText] = useState('Grand Ballroom Access, Standard Floral Stage');
  const [menuText, setMenuText] = useState('2 Welcome Drinks, 4 Starters, 6 Main Courses');
  const [showPkgForm, setShowPkgForm] = useState(false);

  // Media creation state
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaType, setMediaType] = useState<'photo' | 'video' | 'pdf'>('photo');
  const [mediaCategory, setMediaCategory] = useState('Ballroom');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaCaption, setMediaCaption] = useState('');

  const handleSaveHall = async (e: React.FormEvent) => {
    e.preventDefault();
    setHallSaving(true);
    setHallSavedMsg('');
    try {
      await saveHallProfile(hallForm);
      setHallSavedMsg('Hall profile updated in Firestore and synced with Voice Executive.');
    } finally {
      setHallSaving(false);
    }
  };

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = pkgForm.id || `pkg-${Date.now().toString(36)}`;
    await savePackage({
      ...pkgForm,
      id,
      pdfUrl: pkgForm.pdfUrl || `/api/brochures/${id}`,
      inclusions: incText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      menuHighlights: menuText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      updatedAt: new Date().toISOString(),
    });
    setShowPkgForm(false);
  };

  const handleAddMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaTitle.trim() || !mediaUrl.trim()) return;
    const asset: MediaAsset = {
      id: `media-${Date.now().toString(36)}`,
      title: mediaTitle.trim(),
      type: mediaType,
      category: mediaCategory.trim() || 'General',
      url: mediaUrl.trim(),
      caption: mediaCaption.trim(),
      createdAt: new Date().toISOString(),
    };
    await saveMediaAsset(asset);
    setMediaTitle('');
    setMediaUrl('');
    setMediaCaption('');
  };

  if (tab === 'hall') {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-4xl">
        <h2 className="text-lg font-semibold text-slate-900 mb-1">
          Single Banquet Hall Information & Facilities
        </h2>
        <p className="text-xs text-slate-500 mb-6">
          Changes save to Firestore and immediately update the AI Voice Executive knowledge base.
        </p>

        <form onSubmit={handleSaveHall} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Banquet Hall Name</label>
              <input
                type="text"
                value={hallForm.name}
                onChange={(e) => setHallForm((h) => ({ ...h, name: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Tagline</label>
              <input
                type="text"
                value={hallForm.tagline}
                onChange={(e) => setHallForm((h) => ({ ...h, tagline: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Street Address</label>
              <input
                type="text"
                value={hallForm.address}
                onChange={(e) => setHallForm((h) => ({ ...h, address: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">City</label>
              <input
                type="text"
                value={hallForm.city}
                onChange={(e) => setHallForm((h) => ({ ...h, city: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Contact Phone</label>
              <input
                type="text"
                value={hallForm.phone}
                onChange={(e) => setHallForm((h) => ({ ...h, phone: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">WhatsApp Business Number</label>
              <input
                type="text"
                value={hallForm.whatsappNumber}
                onChange={(e) => setHallForm((h) => ({ ...h, whatsappNumber: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Min Capacity</label>
              <input
                type="number"
                value={hallForm.capacityMin}
                onChange={(e) => setHallForm((h) => ({ ...h, capacityMin: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Max Capacity</label>
              <input
                type="number"
                value={hallForm.capacityMax}
                onChange={(e) => setHallForm((h) => ({ ...h, capacityMax: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Valet Parking Cars</label>
              <input
                type="number"
                value={hallForm.parkingCapacity}
                onChange={(e) => setHallForm((h) => ({ ...h, parkingCapacity: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Operating Hours</label>
            <input
              type="text"
              value={hallForm.operatingHours}
              onChange={(e) => setHallForm((h) => ({ ...h, operatingHours: e.target.value }))}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Venue Description</label>
            <textarea
              rows={3}
              value={hallForm.description}
              onChange={(e) => setHallForm((h) => ({ ...h, description: e.target.value }))}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-2">Facilities</label>
            <div className="flex gap-2 mb-3">
              <input
                type="text"
                value={facilityInput}
                onChange={(e) => setFacilityInput(e.target.value)}
                placeholder="Add a facility (e.g. Bridal Suite, DJ Truss)"
                className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
              />
              <button
                type="button"
                onClick={() => {
                  if (!facilityInput.trim()) return;
                  setHallForm((h) => ({
                    ...h,
                    facilities: [...h.facilities, facilityInput.trim()],
                  }));
                  setFacilityInput('');
                }}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
              >
                Add
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {hallForm.facilities.map((fac, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-sm"
                >
                  <span className="truncate">{fac}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setHallForm((h) => ({
                        ...h,
                        facilities: h.facilities.filter((_, i) => i !== idx),
                      }))
                    }
                    className="text-slate-400 hover:text-red-600"
                    aria-label="Remove facility"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {hallSavedMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              {hallSavedMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={hallSaving}
            className="px-5 py-2.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold transition-colors"
          >
            {hallSaving ? 'Saving Hall Profile...' : 'Save Hall Information'}
          </button>
        </form>
      </div>
    );
  }

  if (tab === 'packages') {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Banquet Packages & Per-Plate Pricing</h2>
            <p className="text-xs text-slate-500">
              Authoritative rates used by the AI Voice Executive when quoting customers.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setPkgForm({
                id: '',
                name: '',
                category: 'Wedding',
                pricePerPlate: 1800,
                hallRentalFee: 85000,
                minGuests: 150,
                maxGuests: 600,
                description: '',
                inclusions: [],
                menuHighlights: [],
                pdfUrl: '',
                isActive: true,
                updatedAt: '',
              });
              setIncText('Full Ballroom Access, Mandap Floral Decor, Valet Parking');
              setMenuText('2 Welcome Drinks, 5 Starters, 8 Main Course, 3 Desserts');
              setShowPkgForm((s) => !s);
            }}
            className="px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Package</span>
          </button>
        </div>

        {showPkgForm && (
          <form onSubmit={handleSavePackage} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <input
                type="text"
                placeholder="Package Name"
                value={pkgForm.name}
                onChange={(e) => setPkgForm((p) => ({ ...p, name: e.target.value }))}
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                required
              />
              <select
                value={pkgForm.category}
                onChange={(e) =>
                  setPkgForm((p) => ({ ...p, category: e.target.value as HallPackage['category'] }))
                }
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
              >
                <option value="Wedding">Wedding</option>
                <option value="Reception">Reception</option>
                <option value="Corporate">Corporate</option>
                <option value="Engagement">Engagement</option>
                <option value="Birthday">Birthday</option>
                <option value="All Events">All Events</option>
              </select>
              <input
                type="number"
                placeholder="Price per Plate (₹)"
                value={pkgForm.pricePerPlate}
                onChange={(e) => setPkgForm((p) => ({ ...p, pricePerPlate: Number(e.target.value) }))}
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                required
              />
              <input
                type="number"
                placeholder="Hall Rental Fee (₹)"
                value={pkgForm.hallRentalFee}
                onChange={(e) => setPkgForm((p) => ({ ...p, hallRentalFee: Number(e.target.value) }))}
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                required
              />
              <input
                type="number"
                placeholder="Min Guests"
                value={pkgForm.minGuests}
                onChange={(e) => setPkgForm((p) => ({ ...p, minGuests: Number(e.target.value) }))}
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                required
              />
              <input
                type="number"
                placeholder="Max Guests"
                value={pkgForm.maxGuests}
                onChange={(e) => setPkgForm((p) => ({ ...p, maxGuests: Number(e.target.value) }))}
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                required
              />
            </div>
            <textarea
              rows={2}
              placeholder="Package description..."
              value={pkgForm.description}
              onChange={(e) => setPkgForm((p) => ({ ...p, description: e.target.value }))}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Inclusions (comma-separated)
                </label>
                <input
                  type="text"
                  value={incText}
                  onChange={(e) => setIncText(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Menu Highlights (comma-separated)
                </label>
                <input
                  type="text"
                  value={menuText}
                  onChange={(e) => setMenuText(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-900 text-white text-xs font-semibold"
              >
                Save Package
              </button>
              <button
                type="button"
                onClick={() => setShowPkgForm(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {snapshot.packages.map((pkg) => (
            <div key={pkg.id} className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div>
                    <p className="text-xs font-medium text-amber-700">
                      {pkg.category} · {pkg.minGuests}–{pkg.maxGuests} Guests
                    </p>
                    <h3 className="text-lg font-semibold text-slate-900">{pkg.name}</h3>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-base font-bold text-blue-900">
                      ₹{pkg.pricePerPlate.toLocaleString('en-IN')}/plate
                    </div>
                    <div className="text-xs text-slate-500">
                      + ₹{pkg.hallRentalFee.toLocaleString('en-IN')} rental
                    </div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 mb-3">{pkg.description}</p>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                <a
                  href={pkg.pdfUrl || `/api/brochures/${pkg.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-medium text-blue-900 hover:underline inline-flex items-center gap-1"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Preview Brochure PDF</span>
                </a>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPkgForm(pkg);
                      setIncText(pkg.inclusions.join(', '));
                      setMenuText(pkg.menuHighlights.join(', '));
                      setShowPkgForm(true);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void removePackage(pkg.id)}
                    className="px-2.5 py-1.5 rounded-lg border border-red-200 text-xs text-red-700 hover:bg-red-50"
                    aria-label="Delete package"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6">
        <h2 className="text-lg font-semibold text-slate-900 mb-1">
          Add Hall Photo, Video, or Brochure PDF
        </h2>
        <p className="text-xs text-slate-500 mb-4">
          Assets stored here are shared automatically by the AI Executive over WhatsApp and in the customer gallery.
        </p>
        <form onSubmit={handleAddMedia} className="grid grid-cols-1 sm:grid-cols-5 gap-3">
          <input
            type="text"
            value={mediaTitle}
            onChange={(e) => setMediaTitle(e.target.value)}
            placeholder="Title (e.g. Grand Stage)"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
            required
          />
          <select
            value={mediaType}
            onChange={(e) => setMediaType(e.target.value as 'photo' | 'video' | 'pdf')}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
          >
            <option value="photo">Photo</option>
            <option value="video">Video</option>
            <option value="pdf">Brochure / Menu PDF</option>
          </select>
          <input
            type="text"
            value={mediaCategory}
            onChange={(e) => setMediaCategory(e.target.value)}
            placeholder="Category"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
          />
          <input
            type="text"
            value={mediaUrl}
            onChange={(e) => setMediaUrl(e.target.value)}
            placeholder="Asset URL (/src/... or https://...)"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
            required
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold"
          >
            Add Asset
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {snapshot.mediaLibrary.map((asset) => (
          <div key={asset.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between">
            <div>
              {asset.type === 'photo' ? (
                <div className="aspect-[4/3] bg-slate-100">
                  <img
                    src={asset.url}
                    alt={asset.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="aspect-[4/3] bg-slate-50 flex flex-col items-center justify-center p-6 text-center border-b border-slate-100">
                  <FileText className="w-10 h-10 text-blue-900 mb-2" />
                  <span className="text-xs font-semibold text-slate-700 uppercase">{asset.type}</span>
                </div>
              )}
              <div className="p-4">
                <p className="text-xs font-medium text-amber-700 mb-0.5">
                  {asset.type.toUpperCase()} · {asset.category}
                </p>
                <h3 className="text-sm font-semibold text-slate-900">{asset.title}</h3>
                {asset.caption && <p className="text-xs text-slate-500 mt-1">{asset.caption}</p>}
              </div>
            </div>
            <div className="px-4 pb-4 flex items-center justify-between gap-2">
              <a
                href={asset.url}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-blue-900 hover:underline"
              >
                Open Asset
              </a>
              <button
                type="button"
                onClick={() => void removeMediaAsset(asset.id)}
                className="text-xs text-red-700 hover:underline inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
