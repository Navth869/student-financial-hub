import { addMonths, subDays, startOfDay, endOfDay, isWithinInterval, parseISO } from 'date-fns';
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
    const currentYear = targetDate.getFullYear();
    const currentMonth = targetDate.getMonth();

    let targetDueDate = new Date(currentYear, currentMonth, dueDay);

    if (targetDate > targetDueDate) {
        targetDueDate = addMonths(targetDueDate, 1);
    }

    // Est. Closing Day is fixed exactly 28 days before payment due date
    const estimatedClosingDate = endOfDay(subDays(targetDueDate, gracePeriodDays));
    const statementStart = startOfDay(subMonthsWithDays(estimatedClosingDate, 1));

    return {
        startDate: statementStart,
        endDate: estimatedClosingDate,
        dueDate: targetDueDate,
    };
}

function subMonthsWithDays(date: Date, months: number): Date {
    const d = new Date(date);
    d.setMonth(d.getMonth() - months);
    return d;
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