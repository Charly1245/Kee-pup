import React, { useState } from 'react';
import { ArrowRight, Briefcase, Check, Heart, Layers, ShieldCheck } from 'lucide-react';
import type { CategoryMode } from '../types';

const HERO_DESK_SRC = '/src/assets/images/keepup_editorial_desk_1796756544867.jpg';
const COMPANION_MARK_SRC = '/src/assets/images/keepup_companion_mark_1796756545469.jpg';

interface SignInScreenProps {
  onGoogleSignIn: () => Promise<void>;
  signingIn: boolean;
  authError: string | null;
}

export const SignInScreen: React.FC<SignInScreenProps> = ({
  onGoogleSignIn,
  signingIn,
  authError,
}) => {
  const [deskImgFailed, setDeskImgFailed] = useState(false);
  const [markImgFailed, setMarkImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          {!markImgFailed ? (
            <img
              src={COMPANION_MARK_SRC}
              alt="Kee Pup emblem"
              referrerPolicy="no-referrer"
              onError={() => setMarkImgFailed(true)}
              className="w-9 h-9 rounded-lg object-cover border border-slate-200"
            />
          ) : (
            <div className="w-9 h-9 rounded-lg bg-teal-700 text-white flex items-center justify-center font-display font-bold text-sm">
              KP
            </div>
          )}
          <span className="font-display text-xl font-bold tracking-tight text-slate-900">
            Kee Pup
          </span>
        </div>
        <button
          type="button"
          onClick={onGoogleSignIn}
          disabled={signingIn}
          className="px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          {signingIn ? 'Signing in...' : 'Sign in with Google'}
        </button>
      </header>

      <main className="w-full max-w-6xl mx-auto px-6 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center">
          <p className="text-xs font-medium tracking-wide text-teal-700">
            Personal &amp; Business Relationship Assistant
          </p>
          <h1 className="mt-3 font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12]">
            Never miss a milestone for the people who matter most.
          </h1>
          <p className="mt-5 text-base text-slate-600 leading-relaxed max-w-xl">
            Keep friends and family completely separate from customers and clients. Speak or type
            quick notes, get two-day voice reminders, and send heartfelt or executive messages
            tailored to every relationship.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-4">
            <button
              type="button"
              onClick={onGoogleSignIn}
              disabled={signingIn}
              className="inline-flex items-center justify-center gap-3 px-6 py-3.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 transition-colors disabled:opacity-60 cursor-pointer"
            >
              <span>{signingIn ? 'Connecting to Google...' : 'Continue with Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Private workspace · Personal &amp; Business isolation</span>
            </div>
          </div>

          {authError && (
            <div className="mt-4 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {authError}
            </div>
          )}

          <div className="mt-10 pt-8 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div>
              <p className="text-sm font-semibold text-slate-900">Voice &amp; Text Agent</p>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Speak naturally; Kee Pup classifies Personal vs. Business and fills missing details.
              </p>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">2-Day Voice Briefings</p>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Verbal welcome every time you open the app with urgent upcoming dates.
              </p>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">Adaptive AI Tone</p>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Sweet and warm for loved ones; polished and appreciative for clients.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="h-full min-h-[340px] rounded-xl overflow-hidden border border-slate-200 bg-white">
            {!deskImgFailed ? (
              <img
                src={HERO_DESK_SRC}
                alt="Handwritten greeting card and relationship journal on warm oak desk"
                referrerPolicy="no-referrer"
                onError={() => setDeskImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full min-h-[340px] bg-slate-100 flex flex-col items-center justify-center p-10 text-center">
                <Heart className="w-10 h-10 text-teal-700 mb-3" />
                <p className="font-display text-lg font-semibold text-slate-900">
                  Thoughtful reminders, zero clutter
                </p>
                <p className="mt-1 text-sm text-slate-600 max-w-xs">
                  Organize birthdays, anniversaries, and client milestones in one calm workspace.
                </p>
              </div>
            )}
          </div>
        </div>
      </main>

      <footer className="w-full max-w-6xl mx-auto px-6 py-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
        <span>Kee Pup Relationship Assistant</span>
        <span>Personal &amp; Business CRM · Voice Briefings · Smart Occasions</span>
      </footer>
    </div>
  );
};

interface CategoryOnboardingProps {
  userName: string;
  onSelectCategory: (mode: Exclude<CategoryMode, 'unset'>) => Promise<void>;
  saving: boolean;
}

export const CategoryOnboarding: React.FC<CategoryOnboardingProps> = ({
  userName,
  onSelectCategory,
  saving,
}) => {
  const [selected, setSelected] = useState<Exclude<CategoryMode, 'unset'>>('both');

  const options: {
    id: Exclude<CategoryMode, 'unset'>;
    title: string;
    subtitle: string;
    detail: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'personal',
      title: 'Personal User',
      subtitle: 'Friends and Family',
      detail:
        'Track birthdays, weddings, anniversaries, shared memories, gift ideas, and warm heartfelt messages.',
      icon: <Heart className="w-5 h-5 text-teal-700" />,
    },
    {
      id: 'business',
      title: 'Business Owner',
      subtitle: 'Customers and Clients',
      detail:
        'Manage client birthdays, customer milestones, account preferences, and polished customer-oriented outreach.',
      icon: <Briefcase className="w-5 h-5 text-teal-700" />,
    },
    {
      id: 'both',
      title: 'Both Personal & Business',
      subtitle: 'Strictly Separated Workspaces',
      detail:
        'Keep your friends and family completely isolated from your business clients while managing every date in one app.',
      icon: <Layers className="w-5 h-5 text-teal-700" />,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-3xl w-full bg-white border border-slate-200 rounded-xl p-8 lg:p-10">
        <p className="text-xs font-medium text-teal-700">Welcome, {userName}</p>
        <h1 className="mt-2 font-display text-2xl lg:text-3xl font-bold text-slate-900">
          How will you use Kee Pup?
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Choose the relationship workspace you want to set up. Personal and Business records are
          always kept in separate databases and never mixed. You can adjust this anytime in
          Settings.
        </p>

        <div className="mt-7 grid grid-cols-1 md:grid-cols-3 gap-4">
          {options.map((opt) => {
            const active = selected === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelected(opt.id)}
                className={`text-left p-5 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between ${
                  active
                    ? 'border-teal-700 bg-teal-50/40'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center">
                      {opt.icon}
                    </div>
                    {active && (
                      <span className="w-5 h-5 rounded-full bg-teal-700 text-white flex items-center justify-center">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                  <h2 className="mt-4 font-display text-base font-semibold text-slate-900">
                    {opt.title}
                  </h2>
                  <p className="text-xs font-medium text-teal-700 mt-0.5">{opt.subtitle}</p>
                  <p className="mt-2.5 text-xs text-slate-600 leading-relaxed">{opt.detail}</p>
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-8 pt-6 border-t border-slate-200 flex items-center justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={() => onSelectCategory(selected)}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 transition-colors disabled:opacity-60 cursor-pointer"
          >
            <span>{saving ? 'Setting up workspace...' : 'Enter Kee Pup'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
