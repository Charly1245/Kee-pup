import React, { useState } from 'react';
import {
  ArrowUpDown,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Plus,
  Search,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BusinessContact,
  CategoryMode,
  ContactCategory,
  OccasionMessage,
  OccasionType,
  PersonalContact,
  SpecialOccasion,
} from '../types';
import {
  formatCountdownLabel,
  formatMonthDayFull,
  getDaysUntil,
  getFullMonthName,
  getMonthDaysGrid,
} from '../utils/dates';

interface OccasionsViewProps {
  categoryMode: CategoryMode;
  occasions: SpecialOccasion[];
  messages: OccasionMessage[];
  personalContacts: PersonalContact[];
  businessContacts: BusinessContact[];
  onOpenComposer: (occasion: SpecialOccasion, existingMessage?: OccasionMessage) => void;
  onAddOccasion: (payload: {
    category: ContactCategory;
    contactId: string;
    contactName: string;
    title: string;
    occasionType: OccasionType;
    monthDay: string;
    notes: string;
  }) => Promise<void>;
  onUpdateOccasion: (occasion: SpecialOccasion) => Promise<void>;
  onDeleteOccasion: (id: string) => Promise<void>;
}

const TYPES: OccasionType[] = [
  'Birthday',
  'Wedding',
  'Anniversary',
  'Graduation',
  'Promotion',
  'Customer Milestone',
  'Other',
];

type OccSortKey = 'person' | 'type' | 'date';

export const OccasionsView: React.FC<OccasionsViewProps> = ({
  categoryMode,
  occasions,
  messages,
  personalContacts,
  businessContacts,
  onOpenComposer,
  onAddOccasion,
  onUpdateOccasion,
  onDeleteOccasion,
}) => {
  const [showCalendar, setShowCalendar] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<'all' | ContactCategory>(
    categoryMode === 'personal'
      ? 'personal'
      : categoryMode === 'business'
        ? 'business'
        : 'all',
  );
  const [typeFilter, setTypeFilter] = useState<'all' | OccasionType>('all');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<OccSortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const now = new Date();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  // Add Occasion Form
  const [showAddForm, setShowAddForm] = useState(false);
  const [formCategory, setFormCategory] = useState<ContactCategory>(
    categoryMode === 'business' ? 'business' : 'personal',
  );
  const [formContactId, setFormContactId] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formType, setFormType] = useState<OccasionType>('Birthday');
  const [formMonth, setFormMonth] = useState(String(now.getMonth() + 1).padStart(2, '0'));
  const [formDay, setFormDay] = useState(String(now.getDate()).padStart(2, '0'));
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Inline table row editing
  const [editingOcc, setEditingOcc] = useState<SpecialOccasion | null>(null);

  const q = search.trim().toLowerCase();

  const toggleSort = (key: OccSortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const allowedOccasions = occasions
    .filter((o) => {
      if (categoryMode === 'personal') return o.category === 'personal';
      if (categoryMode === 'business') return o.category === 'business';
      return categoryFilter === 'all' ? true : o.category === categoryFilter;
    })
    .filter((o) => (typeFilter === 'all' ? true : o.occasionType === typeFilter))
    .filter((o) => {
      if (!q) return true;
      return (
        o.contactName.toLowerCase().includes(q) ||
        o.title.toLowerCase().includes(q) ||
        o.occasionType.toLowerCase().includes(q) ||
        o.notes.toLowerCase().includes(q)
      );
    })
    .map((o) => ({ ...o, daysUntil: getDaysUntil(o.monthDay) }))
    .sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'person') cmp = a.contactName.localeCompare(b.contactName);
      else if (sortKey === 'type') cmp = a.occasionType.localeCompare(b.occasionType);
      else cmp = a.daysUntil - b.daysUntil;
      return sortDir === 'asc' ? cmp : -cmp;
    });

  const monthPrefix = `${String(calMonth + 1).padStart(2, '0')}-`;
  const monthOccasions = allowedOccasions.filter((o) => o.monthDay.startsWith(monthPrefix));
  const gridCells = getMonthDaysGrid(calYear, calMonth);

  const selectedMonthDay =
    selectedDay !== null
      ? `${String(calMonth + 1).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`
      : null;

  const tableRows = selectedMonthDay
    ? allowedOccasions.filter((o) => o.monthDay === selectedMonthDay)
    : allowedOccasions;

  const getReminderStatusLabel = (occ: SpecialOccasion & { daysUntil: number }) => {
    const msg = messages.find((m) => m.occasionId === occ.id);
    if (msg?.status === 'sent') return { text: 'Sent', tone: 'text-green-700 font-semibold' };
    if (msg?.status === 'scheduled' || msg?.status === 'approved') {
      return { text: 'Scheduled', tone: 'text-teal-700 font-semibold' };
    }
    if (occ.daysUntil === 0) return { text: 'Due today', tone: 'text-red-700 font-semibold' };
    if (occ.daysUntil <= (occ.reminderDaysBefore || 2)) {
      return { text: 'Two-day reminder active', tone: 'text-amber-700 font-semibold' };
    }
    return { text: 'Two-day reminder pending', tone: 'text-slate-600' };
  };

  const prevMonth = () => {
    setSelectedDay(null);
    if (calMonth === 0) {
      setCalMonth(11);
      setCalYear((y) => y - 1);
    } else {
      setCalMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    setSelectedDay(null);
    if (calMonth === 11) {
      setCalMonth(0);
      setCalYear((y) => y + 1);
    } else {
      setCalMonth((m) => m + 1);
    }
  };

  const contactsForForm = formCategory === 'personal' ? personalContacts : businessContacts;

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = contactsForForm.find((c) => c.id === formContactId) || contactsForForm[0];
    if (!chosen) return;
    setSaving(true);
    try {
      await onAddOccasion({
        category: formCategory,
        contactId: chosen.id,
        contactName: chosen.name,
        title: formTitle.trim() || `${chosen.name}'s ${formType}`,
        occasionType: formType,
        monthDay: `${formMonth}-${formDay}`,
        notes: formNotes.trim(),
      });
      setShowAddForm(false);
      setFormTitle('');
      setFormNotes('');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInlineOccasion = async () => {
    if (!editingOcc) return;
    setSaving(true);
    try {
      await onUpdateOccasion(editingOcc);
      setEditingOcc(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Special Occasions</h1>
          <p className="mt-1 text-sm text-slate-600">
            C. Special Occasions Table &amp; Calendar tracking every birthday, wedding,
            anniversary, graduation, promotion, and customer milestone.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCalendar((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <CalendarIcon className="w-3.5 h-3.5" />
            <span>{showCalendar ? 'Hide Calendar' : 'Show Calendar'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            disabled={personalContacts.length === 0 && businessContacts.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Occasion Row</span>
          </button>
        </div>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Add Row to Special Occasions Table
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {categoryMode === 'both' || categoryMode === 'unset' ? (
              <select
                value={formCategory}
                onChange={(e) => {
                  setFormCategory(e.target.value as ContactCategory);
                  setFormContactId('');
                }}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="personal">Personal Contact</option>
                <option value="business">Business Contact</option>
              </select>
            ) : null}

            <select
              value={formContactId || contactsForForm[0]?.id || ''}
              onChange={(e) => setFormContactId(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
            >
              {contactsForForm.length === 0 ? (
                <option value="">No contacts in this category</option>
              ) : (
                contactsForForm.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>

            <select
              value={formType}
              onChange={(e) => setFormType(e.target.value as OccasionType)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
            >
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="Occasion title (optional)"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={formMonth}
                onChange={(e) => setFormMonth(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              >
                {Array.from({ length: 12 }, (_, idx) => {
                  const m = String(idx + 1).padStart(2, '0');
                  return (
                    <option key={m} value={m}>
                      {getFullMonthName(idx)}
                    </option>
                  );
                })}
              </select>
              <select
                value={formDay}
                onChange={(e) => setFormDay(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg tabular-nums"
              >
                {Array.from({ length: 31 }, (_, idx) => {
                  const d = String(idx + 1).padStart(2, '0');
                  return (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  );
                })}
              </select>
            </div>
            <input
              type="text"
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder="Description / Notes"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3.5 py-1.5 text-xs text-slate-600 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || contactsForForm.length === 0}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Row'}
            </button>
          </div>
        </form>
      )}

      {/* Optional Calendar Grid */}
      {showCalendar && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                {getFullMonthName(calMonth)} {calYear}
              </h2>
              {selectedDay !== null && (
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                >
                  Clear date filter ({formatMonthDayFull(selectedMonthDay || '')})
                </button>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={prevMonth}
                aria-label="Previous month"
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={nextMonth}
                aria-label="Next month"
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-slate-500 mb-1.5">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {gridCells.map((day, idx) => {
              if (day === null) return <div key={`empty_${idx}`} className="h-12" />;
              const mmdd = `${String(calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const hits = monthOccasions.filter((o) => o.monthDay === mmdd);
              const isSelected = selectedDay === day;

              return (
                <button
                  key={mmdd}
                  type="button"
                  onClick={() => setSelectedDay(isSelected ? null : day)}
                  className={`h-12 p-1.5 rounded-lg border text-left flex flex-col justify-between transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-teal-700 bg-teal-50/60'
                      : hits.length > 0
                        ? 'border-amber-300 bg-amber-50/40 hover:border-teal-700'
                        : 'border-slate-100 hover:border-slate-300'
                  }`}
                >
                  <span className="text-xs font-medium text-slate-800 tabular-nums">{day}</span>
                  {hits.length > 0 && (
                    <span className="text-[11px] font-semibold text-teal-800 truncate">
                      {hits.map((h) => h.contactName).join(', ')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Toolbar for C. Special Occasions Table */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          {(categoryMode === 'both' || categoryMode === 'unset') && (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'personal', 'business'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                    categoryFilter === cat ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | OccasionType)}
            className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">All Occasion Types</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search person, occasion, notes..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
          />
        </div>
      </div>

      {/* C. SPECIAL OCCASIONS TABLE */}
      <section className="bg-white border border-slate-300 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-100 border-b border-slate-300 flex items-center justify-between gap-4">
          <h2 className="font-display text-sm font-bold text-slate-900">
            C. Special Occasions Table
            <span className="font-normal text-xs text-slate-500 ml-2 tabular-nums">
              · {tableRows.length} {tableRows.length === 1 ? 'row' : 'rows'}
            </span>
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-300 text-xs text-slate-700">
                <th className="py-2.5 px-3.5 border-r border-slate-200 w-48">
                  <button
                    type="button"
                    onClick={() => toggleSort('person')}
                    className="inline-flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <span>Person / Business</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </button>
                </th>
                <th className="py-2.5 px-3.5 border-r border-slate-200 w-40">
                  <button
                    type="button"
                    onClick={() => toggleSort('type')}
                    className="inline-flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <span>Occasion Type</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </button>
                </th>
                <th className="py-2.5 px-3.5 border-r border-slate-200 w-44">
                  <button
                    type="button"
                    onClick={() => toggleSort('date')}
                    className="inline-flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <span>Occasion Date</span>
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </button>
                </th>
                <th className="py-2.5 px-3.5 border-r border-slate-200 min-w-[220px]">
                  Description / Notes
                </th>
                <th className="py-2.5 px-3.5 border-r border-slate-200 w-48">Reminder Status</th>
                <th className="py-2.5 px-3 text-right w-40 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {tableRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                    No occasion rows match your current filters.
                  </td>
                </tr>
              ) : (
                tableRows.map((occ) => {
                  const existingMsg = messages.find((m) => m.occasionId === occ.id);
                  const statusInfo = getReminderStatusLabel(occ);
                  const isEditing = editingOcc?.id === occ.id;

                  if (isEditing && editingOcc) {
                    return (
                      <tr key={occ.id} className="bg-teal-50/40 align-top">
                        <td className="p-2 border-r border-slate-200 font-medium text-slate-900">
                          {occ.contactName}
                          <div className="text-[11px] text-slate-500 capitalize">
                            {occ.category}
                          </div>
                        </td>
                        <td className="p-2 border-r border-slate-200">
                          <select
                            value={editingOcc.occasionType}
                            onChange={(e) =>
                              setEditingOcc({
                                ...editingOcc,
                                occasionType: e.target.value as OccasionType,
                              })
                            }
                            className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                          >
                            {TYPES.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2 border-r border-slate-200">
                          <input
                            type="text"
                            value={editingOcc.monthDay}
                            onChange={(e) =>
                              setEditingOcc({ ...editingOcc, monthDay: e.target.value })
                            }
                            placeholder="MM-DD"
                            className="w-full px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2 border-r border-slate-200">
                          <input
                            type="text"
                            value={editingOcc.notes}
                            onChange={(e) =>
                              setEditingOcc({ ...editingOcc, notes: e.target.value })
                            }
                            className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                          />
                        </td>
                        <td className="p-2 border-r border-slate-200">
                          <span className={statusInfo.tone}>{statusInfo.text}</span>
                        </td>
                        <td className="p-2 text-right space-x-1 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={handleSaveInlineOccasion}
                            className="p-1.5 bg-teal-700 text-white rounded cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingOcc(null)}
                            className="p-1.5 bg-white border border-slate-300 text-slate-600 rounded cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={occ.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-3.5 border-r border-slate-200">
                        <span className="font-semibold text-slate-900">{occ.contactName}</span>
                        <span className="text-slate-500 ml-1.5 capitalize">
                          ({occ.category})
                        </span>
                      </td>
                      <td
                        onClick={() => setEditingOcc(occ)}
                        title="Click to edit"
                        className="py-2.5 px-3.5 border-r border-slate-200 text-slate-700 cursor-pointer hover:bg-slate-100/60"
                      >
                        {occ.occasionType}
                      </td>
                      <td
                        onClick={() => setEditingOcc(occ)}
                        title="Click to edit date"
                        className="py-2.5 px-3.5 border-r border-slate-200 text-slate-800 tabular-nums cursor-pointer hover:bg-slate-100/60"
                      >
                        <span className="font-medium">{formatMonthDayFull(occ.monthDay)}</span>
                        <span className="text-slate-500 ml-1.5">
                          · {formatCountdownLabel(occ.daysUntil)}
                        </span>
                      </td>
                      <td
                        onClick={() => setEditingOcc(occ)}
                        title="Click to edit notes"
                        className="py-2.5 px-3.5 border-r border-slate-200 text-slate-600 cursor-pointer hover:bg-slate-100/60"
                      >
                        {occ.notes || <span className="text-slate-400">Click to add notes</span>}
                      </td>
                      <td className="py-2.5 px-3.5 border-r border-slate-200">
                        <span className={statusInfo.tone}>{statusInfo.text}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => onOpenComposer(occ, existingMsg)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-700 text-white text-[11px] font-semibold rounded hover:bg-teal-800 cursor-pointer"
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>{existingMsg ? 'Review' : 'Draft Wish'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingOcc(occ)}
                          title="Edit row"
                          className="p-1.5 text-slate-600 hover:text-slate-900 rounded hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteOccasion(occ.id)}
                          title="Delete row"
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-slate-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
