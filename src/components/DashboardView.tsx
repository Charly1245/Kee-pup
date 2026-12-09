import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarDays,
  ChevronRight,
  Clock,
  CreditCard,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  Volume2,
  Wand2,
} from 'lucide-react';
import type {
  ActivityLog,
  BusinessContact,
  NavSection,
  OccasionMessage,
  PersonalContact,
  RelationshipInsight,
  ScheduledTrigger,
  SpecialOccasion,
  UserProfile,
  UserSubscription,
} from '../types';
import { fetchRelationshipInsights, fetchVoiceBriefing } from '../services/aiService';
import {
  formatCountdownLabel,
  formatMonthDay,
  formatTimestamp,
  getDaysUntil,
  getPartOfDay,
} from '../utils/dates';
import { getDaysRemaining } from './SubscriptionSection';

interface DashboardViewProps {
  profile: UserProfile;
  personalContacts: PersonalContact[];
  businessContacts: BusinessContact[];
  occasions: SpecialOccasion[];
  messages: OccasionMessage[];
  scheduledTriggers: ScheduledTrigger[];
  subscription: UserSubscription | null;
  activities: ActivityLog[];
  hasAutoPlayedBriefing: boolean;
  onMarkAutoPlayedBriefing: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenAutoTriggers: () => void;
  onOpenSubscription: () => void;
  onToggleTriggerActive: (trigger: ScheduledTrigger) => Promise<void>;
  onOpenComposer: (occasion: SpecialOccasion, existingMessage?: OccasionMessage) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  profile,
  personalContacts,
  businessContacts,
  occasions,
  messages,
  scheduledTriggers,
  subscription,
  activities,
  hasAutoPlayedBriefing,
  onMarkAutoPlayedBriefing,
  onNavigate,
  onOpenAutoTriggers,
  onOpenSubscription,
  onToggleTriggerActive,
  onOpenComposer,
}) => {
  const [briefingScript, setBriefingScript] = useState<string>('');
  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(null);
  const [loadingBriefing, setLoadingBriefing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [insights, setInsights] = useState<RelationshipInsight[]>([]);
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);

  // Filter occasions strictly by enabled category mode
  const visibleOccasions = occasions
    .filter((o) => {
      if (profile.categoryMode === 'personal') return o.category === 'personal';
      if (profile.categoryMode === 'business') return o.category === 'business';
      return true;
    })
    .map((o) => ({ ...o, daysUntil: getDaysUntil(o.monthDay) }))
    .sort((a, b) => a.daysUntil - b.daysUntil);

  const reminderWindow = profile.reminderDaysBefore ?? 2;
  const twoDayReminders = visibleOccasions.filter((o) => o.daysUntil <= reminderWindow);
  const upcomingTwoWeeks = visibleOccasions.filter((o) => o.daysUntil <= 14);
  const scheduledOrSentCount = messages.filter(
    (m) => m.status === 'scheduled' || m.status === 'approved' || m.status === 'sent',
  ).length;

  const totalContactsCount =
    (profile.categoryMode !== 'business' ? personalContacts.length : 0) +
    (profile.categoryMode !== 'personal' ? businessContacts.length : 0);

  const loadVoiceBriefing = async (autoPlayAfterFetch: boolean) => {
    setLoadingBriefing(true);
    setTtsNotice(null);
    setAutoplayBlocked(false);
    try {
      const summary = upcomingTwoWeeks.slice(0, 6).map((o) => ({
        contactName: o.contactName,
        title: o.title,
        category: o.category,
        daysUntil: o.daysUntil,
      }));
      const res = await fetchVoiceBriefing({
        userName: profile.displayName,
        partOfDay: getPartOfDay(),
        occasionsSummary: summary,
        voiceName: profile.voiceName || 'Kore',
      });
      setBriefingScript(res.script);
      if (res.ttsWarning) {
        setTtsNotice(res.ttsWarning);
      }
      if (res.audioBase64 && res.mimeType) {
        const url = `data:${res.mimeType};base64,${res.audioBase64}`;
        setAudioDataUrl(url);
        if (autoPlayAfterFetch) {
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.onended = () => setIsPlaying(false);
          try {
            await audio.play();
            setIsPlaying(true);
          } catch {
            setAutoplayBlocked(true);
            setIsPlaying(false);
          }
        }
      } else {
        setAudioDataUrl(null);
      }
    } catch (err) {
      setTtsNotice(err instanceof Error ? err.message : 'Voice briefing unavailable.');
    } finally {
      setLoadingBriefing(false);
    }
  };

  useEffect(() => {
    if (!hasAutoPlayedBriefing) {
      onMarkAutoPlayedBriefing();
      if (profile.voiceBriefingEnabled) {
        void loadVoiceBriefing(true);
      } else {
        void loadVoiceBriefing(false);
      }
    }
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
    // Run once on initial workspace entry
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePlayBriefing = async () => {
    if (isPlaying && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
      return;
    }

    if (audioDataUrl) {
      const audio = new Audio(audioDataUrl);
      audioRef.current = audio;
      audio.onended = () => setIsPlaying(false);
      try {
        await audio.play();
        setIsPlaying(true);
        setAutoplayBlocked(false);
      } catch {
        setAutoplayBlocked(true);
      }
      return;
    }

    if (briefingScript && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(briefingScript);
      utter.onend = () => setIsPlaying(false);
      window.speechSynthesis.speak(utter);
      setIsPlaying(true);
    } else {
      await loadVoiceBriefing(true);
    }
  };

  const handleLoadInsights = async () => {
    setLoadingInsights(true);
    setInsightsError(null);
    try {
      const res = await fetchRelationshipInsights({
        personalContacts:
          profile.categoryMode === 'business'
            ? []
            : personalContacts.map((c) => ({
                name: c.name,
                relationship: c.relationship,
                memories: c.memories,
              })),
        businessContacts:
          profile.categoryMode === 'personal'
            ? []
            : businessContacts.map((c) => ({
                name: c.name,
                businessName: c.businessName,
                relationship: c.relationship,
                businessNotes: c.businessNotes,
              })),
        upcomingOccasions: upcomingTwoWeeks.map((o) => ({
          title: o.title,
          category: o.category,
          daysUntil: o.daysUntil,
        })),
      });
      setInsights(res);
    } catch (err) {
      setInsightsError(err instanceof Error ? err.message : 'Unable to generate insights.');
    } finally {
      setLoadingInsights(false);
    }
  };

  const partOfDay = getPartOfDay();

  const subDaysLeft = subscription ? getDaysRemaining(subscription.expiresAtIso) : 30;
  const subNoticeSoon =
    subscription &&
    (subscription.status === 'expired' ||
      subDaysLeft <= (subscription.renewalReminderDaysBefore || 5));

  const armedTriggers = [...scheduledTriggers]
    .filter((t) => t.status === 'scheduled' || t.status === 'paused' || t.status === 'triggered')
    .sort((a, b) => a.scheduledUtcMs - b.scheduledUtcMs);

  return (
    <div className="space-y-6">
      {/* Voice Assistant Briefing Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-700">
              <Volume2 className="w-4 h-4" />
              <span>Kee Pup Voice Assistant · {profile.voiceName}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              Good {partOfDay}, {profile.displayName.split(' ')[0]}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {loadingBriefing
                ? 'Preparing your spoken briefing of upcoming birthdays and client milestones...'
                : briefingScript ||
                  `You have ${upcomingTwoWeeks.length} upcoming occasions in the next 14 days and ${twoDayReminders.length} due within ${reminderWindow} days.`}
            </p>
            {autoplayBlocked && (
              <p className="text-xs text-amber-700">
                Browser autoplay paused audio until clicked. Press Play Briefing to hear your summary.
              </p>
            )}
            {ttsNotice && <p className="text-xs text-slate-500">{ttsNotice}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={loadingBriefing}
              onClick={togglePlayBriefing}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{isPlaying ? 'Pause Briefing' : 'Play Briefing'}</span>
            </button>
            <button
              type="button"
              disabled={loadingBriefing}
              onClick={() => loadVoiceBriefing(true)}
              aria-label="Refresh voice briefing"
              className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-white border border-slate-200 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('agent')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Add via AI Agent</span>
            </button>
          </div>
        </div>
      </section>

      {/* Subscription Status & Upgrade Strip */}
      {subscription && (
        <section
          className={`rounded-xl border px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            subNoticeSoon
              ? 'bg-amber-50 border-amber-200'
              : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center gap-3 text-xs">
            {subNoticeSoon ? (
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            ) : (
              <CreditCard className="w-4 h-4 text-teal-700 shrink-0" />
            )}
            <div>
              <span className="font-semibold text-slate-900">
                {subscription.plan === 'annual'
                  ? 'Annual Plan ($12.00 / yr)'
                  : subscription.plan === 'monthly'
                    ? 'Monthly Plan ($1.50 / mo)'
                    : '30-Day Free Trial ($0)'}
              </span>
              <span className="text-slate-400 mx-2" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-700 tabular-nums">
                {subDaysLeft > 0
                  ? `${subDaysLeft} day${subDaysLeft === 1 ? '' : 's'} left`
                  : 'Period expired'}
              </span>
              {subscription.plan === 'free_trial' && (
                <>
                  <span className="text-slate-400 mx-2" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-teal-800 font-medium">
                    Save 33% ($6/yr) with the $12.00 Annual Plan
                  </span>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSubscription}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>
              {subscription.plan === 'free_trial' ? 'View Plans & Upgrade' : 'Manage Subscription'}
            </span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Due within {reminderWindow} Days</p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {twoDayReminders.length}
          </p>
          <p className="mt-1 text-xs text-amber-700 font-medium">
            {twoDayReminders.length > 0 ? 'Action needed soon' : 'All caught up'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Upcoming (14 Days)</p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {upcomingTwoWeeks.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Birthdays &amp; milestones</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Tracked Relationships</p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {totalContactsCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {profile.categoryMode === 'both'
              ? `${personalContacts.length} Personal · ${businessContacts.length} Business`
              : profile.categoryMode === 'personal'
                ? 'Personal database'
                : 'Business database'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Scheduled &amp; Armed</p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {scheduledOrSentCount + armedTriggers.filter((t) => t.isActive).length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Occasion &amp; auto-trigger messages</p>
        </div>
      </section>

      {/* Two-Day Reminders Priority Queue */}
      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-amber-600" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              {reminderWindow}-Day Automated Reminders
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('occasions')}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
          >
            <span>Open Calendar</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {twoDayReminders.length === 0 ? (
          <div className="p-6 text-sm text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p>
              No occasions fall within the next {reminderWindow} days. Kee Pup checks all your
              Personal and Business dates automatically.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('agent')}
              className="px-4 py-2 text-xs font-semibold text-teal-700 border border-teal-700/30 rounded-lg hover:bg-teal-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tell AI Agent a Date
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {twoDayReminders.map((occ) => {
              const existingMsg = messages.find((m) => m.occasionId === occ.id);
              const urgencyColor =
                occ.daysUntil === 0 ? 'text-red-700' : 'text-amber-700';
              return (
                <div
                  key={occ.id}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className={`font-semibold ${urgencyColor}`}>
                        {formatCountdownLabel(occ.daysUntil)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{occ.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatMonthDay(occ.monthDay)}</span>
                      {existingMsg && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-green-700 font-medium capitalize">
                            Message {existingMsg.status}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-900">{occ.title}</p>
                    {occ.notes && (
                      <p className="mt-0.5 text-xs text-slate-600 line-clamp-1">{occ.notes}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenComposer(occ, existingMsg)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>{existingMsg ? 'Review Message' : 'Craft AI Message'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Upcoming Automated Scheduled Messages */}
      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-teal-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Upcoming Scheduled Auto-Triggers
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenAutoTriggers}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
          >
            <span>Manage Auto-Triggers</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {armedTriggers.length === 0 ? (
          <div className="p-6 text-sm text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p>
              No timed auto-triggers scheduled yet. Pick any template from the 120-message library
              or schedule a custom date and time.
            </p>
            <button
              type="button"
              onClick={onOpenAutoTriggers}
              className="px-4 py-2 text-xs font-semibold text-teal-700 border border-teal-700/30 rounded-lg hover:bg-teal-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Schedule a Message
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {armedTriggers.slice(0, 4).map((trg) => (
              <div
                key={trg.id}
                className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">
                    <span
                      className={`font-semibold ${
                        trg.status === 'triggered'
                          ? 'text-amber-700'
                          : trg.isActive
                            ? 'text-teal-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {trg.status === 'triggered'
                        ? 'Triggered · Ready'
                        : trg.isActive
                          ? 'Active · Armed'
                          : 'Paused'}
                    </span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span className="uppercase">{trg.channel}</span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span className="tabular-nums">
                      {new Intl.DateTimeFormat('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      }).format(new Date(trg.scheduledUtcMs || trg.scheduledAtIso))}
                    </span>
                  </p>
                  <p className="text-sm font-medium text-slate-900 truncate mt-0.5">
                    {trg.contactName} — {trg.subject}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {trg.status !== 'triggered' && (
                    <button
                      type="button"
                      onClick={() => void onToggleTriggerActive(trg)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      {trg.isActive ? (
                        <>
                          <Pause className="w-3 h-3" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3" />
                          <span>Activate</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenAutoTriggers}
                    className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 rounded-lg hover:bg-teal-100 cursor-pointer"
                  >
                    Open
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Split: Upcoming Occasions + Recent Activity & Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-teal-700" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                Next Up on Your Radar
              </h2>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {visibleOccasions.length} total dates
            </span>
          </div>

          {visibleOccasions.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-slate-900">No special occasions yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Add a friend, family member, or client via People &amp; Contacts or the AI Agent.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('contacts')}
                className="mt-4 px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Add First Contact
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {visibleOccasions.slice(0, 6).map((occ) => {
                const existingMsg = messages.find((m) => m.occasionId === occ.id);
                return (
                  <div
                    key={occ.id}
                    className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{occ.title}</p>
                      <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {occ.category === 'personal' ? 'Personal' : 'Business'} · {occ.occasionType} ·{' '}
                        {formatMonthDay(occ.monthDay)} · {formatCountdownLabel(occ.daysUntil)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenComposer(occ, existingMsg)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:border-teal-700 hover:text-teal-700 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {existingMsg ? `Edit (${existingMsg.status})` : 'Draft Wish'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className="lg:col-span-5 space-y-6">
          {/* Phase 3 AI Relationship Insights */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-teal-700" />
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Relationship Follow-Up Ideas
                </h2>
              </div>
              <button
                type="button"
                disabled={loadingInsights || totalContactsCount === 0}
                onClick={handleLoadInsights}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {loadingInsights ? 'Analyzing...' : insights.length ? 'Refresh' : 'Generate Ideas'}
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Actionable outreach suggestions tailored to your saved records.
            </p>

            {insightsError && (
              <p className="mt-3 text-xs text-red-600">{insightsError}</p>
            )}

            {insights.length > 0 ? (
              <div className="mt-4 space-y-3">
                {insights.map((ins, i) => (
                  <div key={i} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-xs text-slate-500 capitalize">
                      {ins.category} · {ins.contactName}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-slate-900">{ins.title}</p>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">{ins.suggestion}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-500">
                {totalContactsCount === 0
                  ? 'Add at least one contact to unlock AI follow-up suggestions.'
                  : 'Click Generate Ideas to get personalized outreach prompts for your contacts and clients.'}
              </p>
            )}
          </section>

          {/* Recent Activity */}
          <section className="bg-white border border-slate-200 rounded-xl">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Recent Activities
              </h2>
            </div>
            {activities.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">
                Your recent contact additions and message approvals will appear here.
              </p>
            ) : (
              <div className="divide-y divide-slate-200">
                {activities.slice(0, 5).map((act) => (
                  <div key={act.id} className="px-6 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 truncate">{act.action}</p>
                      {act.detail && (
                        <p className="text-xs text-slate-500 truncate mt-0.5">{act.detail}</p>
                      )}
                    </div>
                    <span className="text-xs text-slate-400 tabular-nums shrink-0">
                      {formatTimestamp(act.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
