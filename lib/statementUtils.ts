import { subDays, startOfDay, endOfDay, isWithinInterval, parseISO } from 'date-fns';
import { Transaction } from './db';

export interface StatementPeriod {
    startDate: Date;
    endDate: Date;
    dueDate: Date;
}

/**
 * Calculates statement opening and closing timestamps based on a card's due day 
 * using a fixed 28-day interest-free grace period gap.
 */
export function getStatementPeriod(
    targetDate: Date,
    dueDay: number = 20,
    gracePeriodDays: number = 28
): StatementPeriod {
    const dueIn = (monthOffset: number) =>
        dueDateInMonth(targetDate.getFullYear(), targetDate.getMonth() + monthOffset, dueDay);

    // The due day itself still belongs to the current statement
    const offset = startOfDay(targetDate) > dueIn(0) ? 1 : 0;
    const dueDate = dueIn(offset);

    // Est. Closing Day is fixed exactly 28 days before payment due date.
    // It moves with the month length, so each statement starts the day after the previous one closed.
    return {
        startDate: startOfDay(subDays(dueIn(offset - 1), gracePeriodDays - 1)),
        endDate: endOfDay(subDays(dueDate, gracePeriodDays)),
        dueDate,
    };
}

/** Due date in a month, clamped to its length (due day 31 -> 28 Feb). */
function dueDateInMonth(year: number, month: number, dueDay: number): Date {
    return new Date(year, month, Math.min(dueDay, new Date(year, month + 1, 0).getDate()));
}

/**
 * Filters transactions that strictly fall inside the calculated statement period based on date & time.
 */
export function filterTransactionsForStatement(
    transactions: Transaction[],
    cardName: string,
    period: StatementPeriod
): Transaction[] {
    return transactions.filter((tx) => {
        if (tx.paymentMethod !== cardName) return false;
        const txDate = parseISO(tx.date);
        return isWithinInterval(txDate, {
            start: period.startDate,
            end: period.endDate,
        });
    });
}