import { CreditCardPerk, Transaction, Subscription } from './db';
import { getStatementPeriod } from './statementUtils';

export interface ShieldAlert {
    cardName: string;
    dueDayOfMonth: number;
    nextDueDateFormatted: string;
    daysRemaining: number;
    isUrgent: boolean;
    estimatedClosingDateFormatted: string;
    currentCycleBalance: number;
}

export function calculateShieldAlerts(
    cards: CreditCardPerk[],
    transactions: Transaction[],
    subscriptions: Subscription[] = []
): ShieldAlert[] {
    const now = new Date();

    return cards
        .filter((card) => card.isActive)
        .map((card) => {
            const dueDay = card.dueDayOfMonth || 20;

            // Fixed 28 days prior for Est. Statement Closing Day
            const period = getStatementPeriod(now, dueDay, 28);

            // Sum regular transactions in current statement period
            const txTotal = transactions
                .filter((tx) => tx.paymentMethod === card.cardName && tx.type === 'expense')
                .filter((tx) => {
                    const txDate = new Date(tx.date);
                    return txDate >= period.startDate && txDate <= period.endDate;
                })
                .reduce((sum, tx) => sum + tx.amount, 0);

            // Sum subscription charges that fall inside this statement period and are already billed
            const subTotal = subscriptions
                .filter((sub) => sub.paymentMethod === card.cardName)
                .reduce(
                    (sum, sub) =>
                        sum + sub.costHKD * countChargesInPeriod(sub.billingDayOfMonth, period.startDate, period.endDate, now),
                    0
                );

            const currentCycleBalance = txTotal + subTotal;

            const timeDiff = period.dueDate.getTime() - now.getTime();
            const daysRemaining = Math.max(0, Math.ceil(timeDiff / (1000 * 3600 * 24)));

            return {
                cardName: card.cardName,
                dueDayOfMonth: dueDay,
                nextDueDateFormatted: period.dueDate.toLocaleDateString('en-HK', {
                    month: 'short',
                    day: 'numeric',
                }),
                daysRemaining,
                isUrgent: daysRemaining <= 5,
                estimatedClosingDateFormatted: period.endDate.toLocaleDateString('en-HK', {
                    month: 'short',
                    day: 'numeric',
                }),
                currentCycleBalance,
            };
        });
}

/**
 * Number of monthly charges on `billingDay` (clamped to month length) in (start, end], up to `now`.
 * The start is exclusive because consecutive statement periods share their boundary day.
 */
function countChargesInPeriod(billingDay: number, start: Date, end: Date, now: Date): number {
    const last = end < now ? end : now;
    let count = 0;
    for (let y = start.getFullYear(), m = start.getMonth(); new Date(y, m, 1) <= last; m++) {
        const charge = new Date(y, m, Math.min(billingDay, new Date(y, m + 1, 0).getDate()));
        if (charge > start && charge <= last) count++;
    }
    return count;
}

export function summarizeSubscriptions(subscriptions: Subscription[]) {
    const totalMonthlyCostHKD = subscriptions.reduce(
        (sum, sub) => sum + sub.costHKD,
        0
    );
    return { totalMonthlyCostHKD };
}