import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  Check,
  CreditCard,
  Lock,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { PaymentTransaction, UserSubscription } from '../types';
import {
  createStripeCheckoutSession,
  verifySubscriptionPayment,
  type ServerCapabilities,
  type VerifiedSubscriptionPayment,
} from '../services/automationService';

interface SubscriptionSectionProps {
  subscription: UserSubscription;
  transactions: PaymentTransaction[];
  capabilities: ServerCapabilities;
  onActivatePaidPlan: (verified: VerifiedSubscriptionPayment) => Promise<void>;
  onUpdateSubscription: (
    updates: Partial<{
      status: 'active' | 'cancelled' | 'expired';
      autoRenew: boolean;
      autoRenewConsentAtIso: string;
      paymentStatus: 'paid' | 'cancelled' | 'expired' | 'trial_active';
      renewalReminderDaysBefore: number;
      dismissedNoticeForPeriod: string;
    }>,
  ) => Promise<void>;
}

function formatReadableDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
}

export function getDaysRemaining(expiresAtIso: string): number {
  const exp = new Date(expiresAtIso).getTime();
  if (Number.isNaN(exp)) return 0;
  return Math.ceil((exp - Date.now()) / (24 * 60 * 60 * 1000));
}

export const SubscriptionSection: React.FC<SubscriptionSectionProps> = ({
  subscription,
  transactions,
  capabilities,
  onActivatePaidPlan,
  onUpdateSubscription,
}) => {
  const [checkoutPlan, setCheckoutPlan] = useState<'monthly' | 'annual' | null>(null);
  const [cardholderName, setCardholderName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [consentAutoRenew, setConsentAutoRenew] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [updatingPref, setUpdatingPref] = useState(false);

  const daysRemaining = getDaysRemaining(subscription.expiresAtIso);
  const isExpired = subscription.status === 'expired' || daysRemaining <= 0;
  const noticeWindow = subscription.renewalReminderDaysBefore || 5;
  const periodKey = `${subscription.plan}_${subscription.expiresAtIso.slice(0, 10)}`;
  const showUpcomingNotice =
    subscription.dismissedNoticeForPeriod !== periodKey &&
    (isExpired || daysRemaining <= noticeWindow);

  const openCheckout = (plan: 'monthly' | 'annual') => {
    setCheckoutPlan(plan);
    setCardholderName('');
    setCardNumber('');
    setExpiry('');
    setCvc('');
    setConsentAutoRenew(true);
    setCheckoutError(null);
  };

  const handleStripeCheckout = async () => {
    if (!checkoutPlan) return;
    setProcessing(true);
    setCheckoutError(null);
    try {
      const session = await createStripeCheckoutSession({
        plan: checkoutPlan,
        autoRenew: consentAutoRenew,
      });
      if (session.stripeConfigured && session.url) {
        window.location.href = session.url;
        return;
      }
      setCheckoutError('Stripe live checkout is not configured; complete verified card checkout below.');
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to start Stripe checkout.');
    } finally {
      setProcessing(false);
    }
  };

  const handleCardCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutPlan) return;
    setProcessing(true);
    setCheckoutError(null);
    try {
      const verified = await verifySubscriptionPayment({
        plan: checkoutPlan,
        autoRenew: consentAutoRenew,
        cardholderName,
        cardNumber,
        expiry,
        cvc,
      });
      // Immediately clear sensitive card input fields from component memory
      setCardNumber('');
      setExpiry('');
      setCvc('');

      await onActivatePaidPlan(verified);
      setCheckoutPlan(null);
      setStatusMessage(
        `Activated ${
          verified.plan === 'annual' ? 'Annual Plan ($12.00 / 1 year)' : 'Monthly Plan ($1.50 / 1 month)'
        }. Receipt ${verified.transactionId} saved.`,
      );
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Payment verification failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleToggleAutoRenew = async () => {
    if (subscription.plan === 'free_trial') return;
    setUpdatingPref(true);
    setStatusMessage(null);
    try {
      const nextAutoRenew = !subscription.autoRenew;
      await onUpdateSubscription({
        autoRenew: nextAutoRenew,
        autoRenewConsentAtIso: nextAutoRenew ? new Date().toISOString() : '',
        ...(nextAutoRenew && subscription.status === 'cancelled' ? { status: 'active' } : {}),
      });
      setStatusMessage(
        nextAutoRenew
          ? 'Automatic renewal enabled with consent recorded.'
          : 'Automatic renewal turned off. Your access remains active until expiration.',
      );
    } finally {
      setUpdatingPref(false);
    }
  };

  const handleCancelSubscription = async () => {
    setUpdatingPref(true);
    setStatusMessage(null);
    try {
      await onUpdateSubscription({
        status: 'cancelled',
        autoRenew: false,
        paymentStatus: 'cancelled',
      });
      setStatusMessage(
        `Subscription cancelled. Auto-renewal is off and access remains until ${formatReadableDate(
          subscription.expiresAtIso,
        )}.`,
      );
    } finally {
      setUpdatingPref(false);
    }
  };

  const planDisplayName =
    subscription.plan === 'annual'
      ? 'Annual Plan ($12.00 / 1 year)'
      : subscription.plan === 'monthly'
        ? 'Monthly Plan ($1.50 / 1 month)'
        : '30-Day Free Trial ($0)';

  const sortedTransactions = [...transactions].sort((a, b) =>
    b.paidAtIso.localeCompare(a.paidAtIso),
  );

  return (
    <div id="subscription-section" className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900">
          Subscription &amp; Billing
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Start with a full 30-day Free Trial, then continue on Monthly or save 33% with our Most
          Economical Annual Plan.
        </p>
      </div>

      {/* Expiration & Renewal Notification Alert */}
      {showUpcomingNotice && (
        <div
          className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            isExpired
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <div className="text-xs space-y-1">
              <p className="font-semibold">
                {isExpired
                  ? `Your ${planDisplayName} expired on ${formatReadableDate(subscription.expiresAtIso)}`
                  : subscription.plan === 'free_trial'
                    ? `Free Trial expires in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} (${formatReadableDate(subscription.expiresAtIso)})`
                    : subscription.autoRenew
                      ? `Upcoming auto-renewal in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} (${formatReadableDate(subscription.expiresAtIso)})`
                      : `Subscription expires in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} (${formatReadableDate(subscription.expiresAtIso)})`}
              </p>
              <p className="opacity-85">
                {subscription.plan === 'free_trial'
                  ? 'Upgrade to the $12.00 Annual Plan (saves $6/yr over Monthly) before your trial ends to keep uninterrupted scheduling.'
                  : subscription.autoRenew
                    ? `Your saved payment method (${subscription.paymentMethodLabel}) will renew for $${subscription.priceUsd.toFixed(2)}.`
                    : 'Auto-renewal is off. Choose a plan below to renew before access lapses.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {subscription.plan === 'free_trial' && (
              <button
                type="button"
                onClick={() => openCheckout('annual')}
                className="px-3.5 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                Upgrade to Annual ($12)
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                void onUpdateSubscription({ dismissedNoticeForPeriod: periodKey })
              }
              className="px-3 py-1.5 text-xs font-medium bg-white/80 border border-current/20 rounded-lg hover:bg-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {statusMessage && (
        <div className="p-4 rounded-xl bg-green-50 border border-green-200 flex items-center justify-between gap-3 text-xs text-green-800">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span className="font-medium">{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Current Subscription Management Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">
              Current Subscription
            </p>
            <h3 className="font-display text-lg font-bold text-slate-900 mt-0.5">
              {planDisplayName}
            </h3>
          </div>
          <div className="text-left sm:text-right">
            <span
              className={`inline-block text-xs font-semibold capitalize ${
                subscription.status === 'active' || subscription.status === 'trialing'
                  ? 'text-green-700'
                  : subscription.status === 'cancelled'
                    ? 'text-amber-700'
                    : 'text-red-700'
              }`}
            >
              Status: {subscription.status === 'trialing' ? 'Free Trial Active' : subscription.status}
            </span>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {daysRemaining > 0
                ? `${daysRemaining} day${daysRemaining === 1 ? '' : 's'} remaining`
                : 'Period ended'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <p className="text-slate-500">Activated On</p>
            <p className="font-semibold text-slate-900 mt-1 tabular-nums">
              {formatReadableDate(subscription.activatedAtIso)}
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <p className="text-slate-500">
              {subscription.autoRenew ? 'Next Renewal Date' : 'Expires On'}
            </p>
            <p className="font-semibold text-slate-900 mt-1 tabular-nums">
              {formatReadableDate(subscription.expiresAtIso)}
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <p className="text-slate-500">Payment Status</p>
            <p className="font-semibold text-slate-900 mt-1 capitalize">
              {subscription.paymentStatus.replace('_', ' ')}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              {subscription.paymentMethodLabel}
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <p className="text-slate-500">Auto-Renewal</p>
            <p className="font-semibold text-slate-900 mt-1">
              {subscription.plan === 'free_trial'
                ? 'Off (Trial ends automatically)'
                : subscription.autoRenew
                  ? 'Enabled (Consented)'
                  : 'Off'}
            </p>
            {subscription.autoRenewConsentAtIso && subscription.autoRenew && (
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                Consented {formatReadableDate(subscription.autoRenewConsentAtIso)}
              </p>
            )}
          </div>
        </div>

        {/* Management Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-2 text-xs">
            <label className="text-slate-600">Renewal Reminder Notice:</label>
            <select
              value={subscription.renewalReminderDaysBefore || 5}
              onChange={(e) =>
                void onUpdateSubscription({ renewalReminderDaysBefore: Number(e.target.value) })
              }
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 tabular-nums"
            >
              <option value={1}>1 day before</option>
              <option value={3}>3 days before</option>
              <option value={5}>5 days before</option>
              <option value={7}>7 days before</option>
              <option value={14}>14 days before</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subscription.plan !== 'free_trial' && (
              <>
                <button
                  type="button"
                  disabled={updatingPref}
                  onClick={() => void handleToggleAutoRenew()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {subscription.autoRenew ? 'Turn Off Auto-Renew' : 'Enable Auto-Renew'}
                  </span>
                </button>
                {subscription.status !== 'cancelled' && (
                  <button
                    type="button"
                    disabled={updatingPref}
                    onClick={() => void handleCancelSubscription()}
                    className="px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer disabled:opacity-50"
                  >
                    Cancel Subscription
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      {/* Pricing Plans Comparison Grid */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Free Trial */}
        <div
          className={`bg-white rounded-xl p-6 border flex flex-col justify-between gap-5 ${
            subscription.plan === 'free_trial' ? 'border-slate-900' : 'border-slate-200'
          }`}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900">Free Trial</h3>
              {subscription.plan === 'free_trial' && (
                <span className="text-[11px] font-semibold text-teal-700">Current Plan</span>
              )}
            </div>
            <div>
              <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
                $0
              </span>
              <span className="text-xs text-slate-500 ml-1.5">/ 30 days</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Automatically activated for every new account. Full access for 30 days with zero card
              required.
            </p>
            <ul className="space-y-2 text-xs text-slate-700 pt-2 border-t border-slate-100">
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>Personal &amp; Business spreadsheet tables</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>All 120 Special Messages templates</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>AI Voice Agent &amp; Auto-Trigger scheduling</span>
              </li>
            </ul>
          </div>

          <div className="pt-2">
            <div className="w-full py-2.5 text-center text-xs font-semibold text-slate-600 bg-slate-100 rounded-lg">
              {subscription.plan === 'free_trial'
                ? isExpired
                  ? '30-Day Trial Ended'
                  : `Active · ${daysRemaining} days left`
                : 'Starter Trial Included'}
            </div>
          </div>
        </div>

        {/* Monthly Plan */}
        <div
          className={`bg-white rounded-xl p-6 border flex flex-col justify-between gap-5 ${
            subscription.plan === 'monthly' && subscription.status === 'active'
              ? 'border-slate-900'
              : 'border-slate-200'
          }`}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900">Monthly Plan</h3>
              {subscription.plan === 'monthly' && subscription.status === 'active' && (
                <span className="text-[11px] font-semibold text-teal-700">Current Plan</span>
              )}
            </div>
            <div>
              <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
                $1.50
              </span>
              <span className="text-xs text-slate-500 ml-1.5">/ 1 month</span>
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              Equals $18.00 per year across 12 monthly payments.
            </p>
            <ul className="space-y-2 text-xs text-slate-700 pt-2 border-t border-slate-100">
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>Uninterrupted AI Agent &amp; Voice Briefings</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>Unlimited 24/7 background auto-triggers</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>Cancel or switch to Annual anytime</span>
              </li>
            </ul>
          </div>

          <button
            type="button"
            onClick={() => openCheckout('monthly')}
            className="w-full py-2.5 px-4 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            {subscription.plan === 'monthly' && subscription.status === 'active'
              ? 'Renew Monthly ($1.50)'
              : 'Choose Monthly ($1.50 / mo)'}
          </button>
        </div>

        {/* Annual Plan — Visually Recommended Most Economical Option */}
        <div className="bg-teal-50/40 rounded-xl p-6 border-2 border-teal-700 flex flex-col justify-between gap-5 relative">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900">Annual Plan</h3>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-teal-700 text-white text-[11px] font-semibold">
                <Sparkles className="w-3 h-3" />
                <span>Most Economical · Save 33%</span>
              </span>
            </div>

            <div>
              <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
                $12.00
              </span>
              <span className="text-xs text-slate-600 ml-1.5">/ 1 year</span>
            </div>

            <div className="p-2.5 rounded-lg bg-white border border-teal-200 text-xs text-teal-900 tabular-nums">
              <p className="font-semibold">
                Only $1.00/month effective — Save $6.00/year
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Compared to 12 months at $1.50/mo ($18.00/yr)
              </p>
            </div>

            <ul className="space-y-2 text-xs text-slate-800 pt-1">
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>Full year of Kee Pup AI &amp; Contact Tables</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>24/7 server auto-triggers &amp; webhook delivery</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>Lowest annual rate + renewal reminders</span>
              </li>
            </ul>
          </div>

          <button
            type="button"
            onClick={() => openCheckout('annual')}
            className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
          >
            {subscription.plan === 'annual' && subscription.status === 'active'
              ? 'Renew Annual ($12.00 / yr)'
              : 'Get Best Value · Annual ($12.00 / yr)'}
          </button>
        </div>
      </section>

      {/* Transaction Receipts Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-teal-700" />
            <span>Verified Payment History &amp; Receipts</span>
          </h3>
          <span className="text-xs text-slate-500 tabular-nums">
            {sortedTransactions.length} receipt{sortedTransactions.length === 1 ? '' : 's'}
          </span>
        </div>

        {sortedTransactions.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            No paid transactions yet. You are currently on your 30-day Free Trial ($0).
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4 font-semibold">Date</th>
                  <th className="py-2.5 px-4 font-semibold">Plan</th>
                  <th className="py-2.5 px-4 font-semibold">Amount</th>
                  <th className="py-2.5 px-4 font-semibold">Payment Method</th>
                  <th className="py-2.5 px-4 font-semibold">Auto-Renew Consent</th>
                  <th className="py-2.5 px-4 font-semibold">Receipt ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {sortedTransactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 px-4 tabular-nums text-slate-700">
                      {formatReadableDate(tx.paidAtIso)}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 capitalize">
                      {tx.plan === 'annual' ? 'Annual Plan (1 yr)' : 'Monthly Plan (1 mo)'}
                    </td>
                    <td className="py-2.5 px-4 tabular-nums font-semibold text-slate-900">
                      ${tx.amountUsd.toFixed(2)} {tx.currency}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{tx.paymentMethodLabel}</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {tx.autoRenewConsented ? 'Consented' : 'One-time'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">{tx.id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Checkout & Verification Modal */}
      {checkoutPlan && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-xs text-teal-700 font-semibold">
                  {checkoutPlan === 'annual'
                    ? 'Most Economical Plan · Save 33%'
                    : 'Flexible Monthly Billing'}
                </p>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {checkoutPlan === 'annual'
                    ? 'Upgrade to Annual ($12.00 / 1 year)'
                    : 'Subscribe Monthly ($1.50 / 1 month)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutPlan(null)}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCardCheckoutSubmit} className="p-6 overflow-y-auto space-y-4">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-slate-900">
                    {checkoutPlan === 'annual' ? 'Kee Pup Annual Plan' : 'Kee Pup Monthly Plan'}
                  </p>
                  <p className="text-slate-500 mt-0.5 tabular-nums">
                    Starts today · Valid for{' '}
                    {checkoutPlan === 'annual' ? '12 months (365 days)' : '1 month (30 days)'}
                  </p>
                </div>
                <p className="font-display text-xl font-bold text-slate-900 tabular-nums">
                  {checkoutPlan === 'annual' ? '$12.00' : '$1.50'}
                </p>
              </div>

              {capabilities.stripeLiveReady && (
                <div className="space-y-2 pb-3 border-b border-slate-200">
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => void handleStripeCheckout()}
                    className="w-full py-2.5 px-4 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Pay via Stripe Secure Checkout</span>
                  </button>
                  <p className="text-[11px] text-center text-slate-500">
                    or complete verified card checkout below
                  </p>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cardholder Name
                  </label>
                  <input
                    type="text"
                    required
                    value={cardholderName}
                    onChange={(e) => setCardholderName(e.target.value)}
                    placeholder="Full name on card"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Card Number
                  </label>
                  <div className="relative">
                    <CreditCard className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      autoComplete="cc-number"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value)}
                      placeholder="1234 5678 9012 3456"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Expiry (MM/YY)
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="cc-exp"
                      value={expiry}
                      onChange={(e) => setExpiry(e.target.value)}
                      placeholder="MM/YY"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Security Code (CVC)
                    </label>
                    <input
                      type="password"
                      required
                      maxLength={4}
                      autoComplete="cc-csc"
                      value={cvc}
                      onChange={(e) => setCvc(e.target.value)}
                      placeholder="3 or 4 digits"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Explicit Auto-Renewal Consent */}
              <label className="flex items-start gap-2.5 p-3.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAutoRenew}
                  onChange={(e) => setConsentAutoRenew(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-teal-700 cursor-pointer"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  <strong>Auto-Renewal Consent:</strong> Automatically renew my{' '}
                  {checkoutPlan === 'annual' ? 'Annual Plan ($12.00/yr)' : 'Monthly Plan ($1.50/mo)'}{' '}
                  at the end of each billing cycle until I cancel or turn off auto-renew in Settings.
                </span>
              </label>

              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                <span>
                  Card numbers and security codes are verified in transit and never stored by Kee
                  Pup.
                </span>
              </div>

              {checkoutError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {checkoutError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCheckoutPlan(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processing}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  <CalendarCheck className="w-3.5 h-3.5" />
                  <span>
                    {processing
                      ? 'Verifying Payment...'
                      : checkoutPlan === 'annual'
                        ? 'Pay & Activate $12.00/yr'
                        : 'Pay & Activate $1.50/mo'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
