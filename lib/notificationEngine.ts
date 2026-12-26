import { differenceInCalendarDays, format } from 'date-fns';
import { CreditCardPerk, Subscription } from './db';
import { getStatementPeriod } from './statementUtils';

// Task 4.3: when to warn (days before the date)
export const SUBSCRIPTION_LEAD_DAYS = 3;
export const CARD_DUE_STAGES = [10, 7, 3]; // descending

export interface PaymentAlert {
    key: string; // unique per item + date + stage, used to send each alert once
    kind: 'subscription' | 'card_due';
    title: string;
    body: string;
    date: Date;
    daysRemaining: number;
}

/** Next date a subscription charges on (day clamped to the month's length). */
export function nextBillingDate(billingDay: number, now: Date): Date {
    const candidate = (y: number, m: number) =>
        new Date(y, m, Math.min(billingDay, new Date(y, m + 1, 0).getDate()));
    const thisMonth = candidate(now.getFullYear(), now.getMonth());
    return differenceInCalendarDays(thisMonth, now) >= 0
        ? thisMonth
        : candidate(now.getFullYear(), now.getMonth() + 1);
}

/**
 * Returns the alerts that are due right now.
 * Subscriptions: within 3 days of the next charge.
 * Cards: the 10 / 7 / 3-day stage the due date currently falls in.
 */
export function evaluateAlerts(
    cards: CreditCardPerk[],
    subscriptions: Subscription[],
    now: Date = new Date()
): PaymentAlert[] {
    const alerts: PaymentAlert[] = [];

    for (const sub of subscriptions) {
        const date = nextBillingDate(sub.billingDayOfMonth, now);
        const days = differenceInCalendarDays(date, now);
        if (days <= SUBSCRIPTION_LEAD_DAYS) {
            alerts.push({
                key: `sub:${sub.name}:${format(date, 'yyyy-MM-dd')}`,
                kind: 'subscription',
                title: `${sub.name} renews ${days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}`,
                body: `HKD ${sub.costHKD} will be charged to ${sub.paymentMethod} on ${format(date, 'd MMM')}.`,
                date,
                daysRemaining: days,
            });
        }
    }

    for (const card of cards.filter((c) => c.isActive)) {
        const date = getStatementPeriod(now, card.dueDayOfMonth || 20).dueDate;
        const days = differenceInCalendarDays(date, now);
        // Smallest stage that still covers `days`, e.g. 8 days left -> 10-day stage
        const stage = [...CARD_DUE_STAGES].reverse().find((s) => days <= s);
        if (stage !== undefined) {
            alerts.push({
                key: `card:${card.cardName}:${format(date, 'yyyy-MM-dd')}:${stage}`,
                kind: 'card_due',
                title: `${card.cardName} payment due ${days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}`,
                body: `Pay by ${format(date, 'd MMM')} to avoid interest.`,
                date,
                daysRemaining: days,
            });
        }
    }

    return alerts.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

const SENT_KEY = 'sentPaymentAlerts';

/** Shows each alert once as a browser notification, if permission was granted. */
export async function sendBrowserNotifications(alerts: PaymentAlert[]): Promise<number> {
    if (typeof window === 'undefined' || !('Notification' in window)) return 0;
    if (Notification.permission !== 'granted') return 0;

    const sent = new Set<string>(JSON.parse(localStorage.getItem(SENT_KEY) || '[]'));
    const fresh = alerts.filter((a) => !sent.has(a.key));
    const registration =
        'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;

    for (const alert of fresh) {
        const options = { body: alert.body, tag: alert.key, icon: '/icon-192x192.png' };
        // Mobile Chrome only allows notifications through a service worker
        if (registration) await registration.showNotification(alert.title, options);
        else new Notification(alert.title, options);
        sent.add(alert.key);
    }
    localStorage.setItem(SENT_KEY, JSON.stringify([...sent]));
    return fresh.length;
}
