import React, { useState } from 'react';
import {
  CalendarPlus,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BusinessContact,
  ContactCategory,
  OccasionMessage,
  OccasionType,
  PersonalContact,
  SpecialOccasion,
} from '../types';
import { formatCountdownLabel, formatMonthDayFull, getDaysUntil } from '../utils/dates';

interface ContactProfileModalProps {
  open: boolean;
  category: ContactCategory;
  personalContact?: PersonalContact;
  businessContact?: BusinessContact;
  occasions: SpecialOccasion[];
  messages: OccasionMessage[];
  onClose: () => void;
  onUpdatePersonal: (contact: PersonalContact) => Promise<void>;
  onUpdateBusiness: (contact: BusinessContact) => Promise<void>;
  onDeleteContact: (
    category: ContactCategory,
    contactId: string,
    linkedOccasionIds: string[],
  ) => Promise<void>;
  onAddOccasion: (payload: {
    category: ContactCategory;
    contactId: string;
    contactName: string;
    title: string;
    occasionType: OccasionType;
    monthDay: string;
    notes: string;
  }) => Promise<void>;
  onOpenComposer: (occasion: SpecialOccasion, existingMessage?: OccasionMessage) => void;
}

export const ContactProfileModal: React.FC<ContactProfileModalProps> = ({
  open,
  category,
  personalContact,
  businessContact,
  occasions,
  messages,
  onClose,
  onUpdatePersonal,
  onUpdateBusiness,
  onDeleteContact,
  onAddOccasion,
  onOpenComposer,
}) => {
  const [editing, setEditing] = useState(false);
  const [addingOccasion, setAddingOccasion] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);

  // Edit states
  const [editName, setEditName] = useState('');
  const [editBusinessName, setEditBusinessName] = useState('');
  const [editRelationship, setEditRelationship] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editSocialOrChannels, setEditSocialOrChannels] = useState('');
  const [editExtra, setEditExtra] = useState('');
  const [editLocation, setEditLocation] = useState('');

  // Extra occasion states
  const [newOccTitle, setNewOccTitle] = useState('');
  const [newOccType, setNewOccType] = useState<OccasionType>('Anniversary');
  const [newOccMonth, setNewOccMonth] = useState('06');
  const [newOccDay, setNewOccDay] = useState('15');
  const [newOccNotes, setNewOccNotes] = useState('');

  if (!open) return null;
  const contact = category === 'personal' ? personalContact : businessContact;
  if (!contact) return null;

  const linkedOccasions = occasions
    .filter((o) => o.contactId === contact.id && o.category === category)
    .sort((a, b) => getDaysUntil(a.monthDay) - getDaysUntil(b.monthDay));

  const linkedMessages = messages.filter(
    (m) => m.contactId === contact.id && m.category === category,
  );

  const startEditing = () => {
    if (category === 'personal' && personalContact) {
      setEditName(personalContact.name);
      setEditRelationship(personalContact.relationship);
      setEditNotes(personalContact.memories);
      setEditPhone(personalContact.phone);
      setEditEmail(personalContact.email);
      setEditSocialOrChannels(personalContact.socialMedia);
      setEditExtra(personalContact.giftIdeas);
      setEditLocation(personalContact.location);
    } else if (category === 'business' && businessContact) {
      setEditName(businessContact.name);
      setEditBusinessName(businessContact.businessName);
      setEditRelationship(businessContact.relationship);
      setEditNotes(businessContact.businessNotes);
      setEditPhone(businessContact.phone);
      setEditEmail(businessContact.email);
      setEditSocialOrChannels(businessContact.channels);
      setEditExtra(businessContact.accountTier);
    }
    setEditing(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (category === 'personal' && personalContact) {
        await onUpdatePersonal({
          ...personalContact,
          name: editName.trim() || personalContact.name,
          relationship: editRelationship.trim() || personalContact.relationship,
          memories: editNotes.trim(),
          phone: editPhone.trim(),
          email: editEmail.trim(),
          socialMedia: editSocialOrChannels.trim(),
          giftIdeas: editExtra.trim(),
          location: editLocation.trim(),
        });
      } else if (category === 'business' && businessContact) {
        await onUpdateBusiness({
          ...businessContact,
          name: editName.trim() || businessContact.name,
          businessName: editBusinessName.trim(),
          relationship: editRelationship.trim() || businessContact.relationship,
          businessNotes: editNotes.trim(),
          phone: editPhone.trim(),
          email: editEmail.trim(),
          channels: editSocialOrChannels.trim(),
          accountTier: editExtra.trim(),
        });
      }
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateExtraOccasion = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const monthDay = `${newOccMonth.padStart(2, '0')}-${newOccDay.padStart(2, '0')}`;
      await onAddOccasion({
        category,
        contactId: contact.id,
        contactName: contact.name,
        title: newOccTitle.trim() || `${contact.name}'s ${newOccType}`,
        occasionType: newOccType,
        monthDay,
        notes: newOccNotes.trim(),
      });
      setAddingOccasion(false);
      setNewOccTitle('');
      setNewOccNotes('');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    try {
      await onDeleteContact(
        category,
        contact.id,
        linkedOccasions.map((o) => o.id),
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-end">
      <div className="bg-white border-l border-slate-200 w-full max-w-xl h-full flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-slate-500">
              {category === 'personal' ? 'Personal Profile' : 'Business Profile'} ·{' '}
              {contact.relationship}
            </p>
            <h2 className="font-display text-xl font-bold text-slate-900 truncate">
              {contact.name}
            </h2>
            {category === 'business' && businessContact?.businessName && (
              <p className="text-xs text-slate-600 truncate">{businessContact.businessName}</p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!editing && (
              <button
                type="button"
                onClick={startEditing}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Edit Profile
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile"
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {editing ? (
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Name</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Relationship
                  </label>
                  <input
                    type="text"
                    required
                    value={editRelationship}
                    onChange={(e) => setEditRelationship(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {category === 'business' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Business Name
                  </label>
                  <input
                    type="text"
                    value={editBusinessName}
                    onChange={(e) => setEditBusinessName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Location</label>
                  <input
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {category === 'personal'
                    ? 'Personal Memories / What Makes Them Special'
                    : 'Business Notes / Customer Preferences'}
                </label>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {category === 'personal' ? 'Social Media' : 'Channels'}
                  </label>
                  <input
                    type="text"
                    value={editSocialOrChannels}
                    onChange={(e) => setEditSocialOrChannels(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {category === 'personal' ? 'Gift Ideas' : 'Account Tier'}
                </label>
                <input
                  type="text"
                  value={editExtra}
                  onChange={(e) => setEditExtra(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <section className="space-y-3">
                <h3 className="text-xs font-semibold text-slate-500">Contact Details</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-xs text-slate-500 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5" /> Phone
                    </p>
                    <p className="mt-1 font-medium text-slate-900">
                      {contact.phone || 'Not added'}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-xs text-slate-500 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5" /> Email
                    </p>
                    <p className="mt-1 font-medium text-slate-900 truncate">
                      {contact.email || 'Not added'}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 sm:col-span-2">
                    <p className="text-xs text-slate-500 flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5" />{' '}
                      {category === 'personal' ? 'Social Media' : 'Available Channels'}
                    </p>
                    <p className="mt-1 font-medium text-slate-900">
                      {category === 'personal'
                        ? personalContact?.socialMedia || 'Not added'
                        : businessContact?.channels || 'Not added'}
                    </p>
                  </div>
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-500">
                  {category === 'personal'
                    ? 'Personal Memories / What Makes Them Special'
                    : 'Business Notes / Customer Preferences'}
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed p-4 rounded-lg border border-slate-200 bg-white">
                  {(category === 'personal'
                    ? personalContact?.memories
                    : businessContact?.businessNotes) || 'No notes recorded yet.'}
                </p>
              </section>

              <section className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="p-3.5 rounded-lg border border-slate-200">
                  <p className="text-xs text-slate-500">
                    {category === 'personal' ? 'Gift Ideas' : 'Account Tier'}
                  </p>
                  <p className="mt-1 font-medium text-slate-900">
                    {(category === 'personal'
                      ? personalContact?.giftIdeas
                      : businessContact?.accountTier) || 'None specified'}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200">
                  <p className="text-xs text-slate-500">
                    {category === 'personal' ? 'Location' : 'Primary Date'}
                  </p>
                  <p className="mt-1 font-medium text-slate-900">
                    {category === 'personal'
                      ? personalContact?.location || 'Not specified'
                      : `${businessContact?.importantDateLabel} · ${formatMonthDayFull(businessContact?.importantDate || '')}`}
                  </p>
                </div>
              </section>
            </>
          )}

          <section className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Special Occasions ({linkedOccasions.length})
              </h3>
              <button
                type="button"
                onClick={() => setAddingOccasion((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Date</span>
              </button>
            </div>

            {addingOccasion && (
              <form
                onSubmit={handleCreateExtraOccasion}
                className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={newOccTitle}
                    onChange={(e) => setNewOccTitle(e.target.value)}
                    placeholder="Occasion title"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                  <select
                    value={newOccType}
                    onChange={(e) => setNewOccType(e.target.value as OccasionType)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  >
                    {[
                      'Birthday',
                      'Wedding',
                      'Anniversary',
                      'Graduation',
                      'Promotion',
                      'Customer Milestone',
                      'Other',
                    ].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={newOccMonth}
                    onChange={(e) => setNewOccMonth(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  >
                    {Array.from({ length: 12 }, (_, idx) => {
                      const m = String(idx + 1).padStart(2, '0');
                      return (
                        <option key={m} value={m}>
                          Month {m}
                        </option>
                      );
                    })}
                  </select>
                  <select
                    value={newOccDay}
                    onChange={(e) => setNewOccDay(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  >
                    {Array.from({ length: 31 }, (_, idx) => {
                      const d = String(idx + 1).padStart(2, '0');
                      return (
                        <option key={d} value={d}>
                          Day {d}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <input
                  type="text"
                  value={newOccNotes}
                  onChange={(e) => setNewOccNotes(e.target.value)}
                  placeholder="Optional note for this occasion"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAddingOccasion(false)}
                    className="px-3 py-1.5 text-xs text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                    <span>Save Occasion</span>
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {linkedOccasions.map((occ) => {
                const days = getDaysUntil(occ.monthDay);
                const latestMsg = linkedMessages.find((m) => m.occasionId === occ.id);
                return (
                  <div
                    key={occ.id}
                    className="p-3.5 flex items-center justify-between gap-3 bg-white"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{occ.title}</p>
                      <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {formatMonthDayFull(occ.monthDay)} · {occ.occasionType} ·{' '}
                        {formatCountdownLabel(days)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenComposer(occ, latestMsg)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>{latestMsg ? 'Review Message' : 'Draft Message'}</span>
                    </button>
                  </div>
                );
              })}
              {linkedOccasions.length === 0 && (
                <p className="p-4 text-xs text-slate-500">No occasions linked yet.</p>
              )}
            </div>
          </section>

          <section className="pt-4 border-t border-slate-200">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Contact &amp; Linked Occasions</span>
              </button>
            ) : (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-center justify-between gap-3">
                <p className="text-xs text-red-800">
                  Remove {contact.name} and {linkedOccasions.length} occasion(s)?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1 text-xs text-slate-700 bg-white border border-slate-200 rounded-md cursor-pointer"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDelete}
                    className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 rounded-md cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
