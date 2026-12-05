import { getDaysInMonth, isSameMonth } from 'date-fns';
import { MonthProfile, Subscription, Transaction } from './db';

// Task 5.1: month profiles and their flex-spend multipliers (project_spec.md, Feature D)
export const MONTH_PROFILES: Record<MonthProfile, { label: string; multiplier: number }> = {
    hall_move_in: { label: 'Hall Move-In', multiplier: 1.4 },
    exam_grind: { label: 'Exam Grind', multiplier: 0.7 },
    o_camp: { label: 'Orientation Camp', multiplier: 1.5 },
    summer_internship: { label: 'Summer Internship', multiplier: 0.9 },
};

// Spec: MUST = Food, Rent, Tuition; FLEX = Entertainment, Shopping.
// Used as the default tag in the form and for expenses logged before tagging existed.
const MUST_CATEGORIES = new Set(['Dining', 'Transport', 'Supermarket', 'Tuition']);

export function defaultExpenseTag(category: string): 'must' | 'flex' {
    return MUST_CATEGORIES.has(category) ? 'must' : 'flex';
}

export function expenseTagOf(tx: Transaction): 'must' | 'flex' {
    return tx.expenseTag ?? defaultExpenseTag(tx.category);
}

export interface MonthProjection {
    daysElapsed: number;
    daysInMonth: number;
    multiplier: number;
    mustToDate: number;
    subscriptionsTotal: number;
    flexToDate: number;
    projectedFlex: number;
    projectedExpense: number;
    revenueToDate: number;
    incomeBaseline: number;
    projectedBalance: number;
    /** Cumulative logged spend per day up to today, then a straight line to projectedExpense. */
    series: { day: number; actual?: number; projected: number }[];
}

/**
 * Task 5.2: Projected Expense = Fixed Must + (Flex to date / Days elapsed x Days in month x Multiplier)
 * Fixed Must = must-tagged expenses this month + monthly subscriptions (not logged as transactions).
 * Projected end-of-month balance = revenue this month + income baseline (internship only) - projected expense.
 */
export function projectMonth(
    transactions: Transaction[],
    subscriptions: Subscription[],
    profile: MonthProfile | undefined,
    incomeBaseline = 0,
    now: Date = new Date()
): MonthProjection {
    const daysElapsed = now.getDate();
    const daysInMonth = getDaysInMonth(now);
    const multiplier = profile ? MONTH_PROFILES[profile].multiplier : 1;
    const baseline = profile === 'summer_internship' ? incomeBaseline : 0;

    const thisMonth = transactions.filter((tx) => isSameMonth(new Date(tx.date), now));
    const expenses = thisMonth.filter((tx) => tx.type === 'expense');
    const sum = (txs: Transaction[]) => txs.reduce((s, tx) => s + tx.amount, 0);

    const mustToDate = sum(expenses.filter((tx) => expenseTagOf(tx) === 'must'));
    const flexToDate = sum(expenses.filter((tx) => expenseTagOf(tx) === 'flex'));
    const subscriptionsTotal = subscriptions.reduce((s, sub) => s + sub.costHKD, 0);
    const revenueToDate = sum(thisMonth.filter((tx) => tx.type === 'revenue'));

    const fixedMust = mustToDate + subscriptionsTotal;
    const dailyFlex = (flexToDate / daysElapsed) * multiplier;
    const projectedFlex = dailyFlex * daysInMonth;
    const projectedExpense = fixedMust + projectedFlex;

    // Chart series: actual cumulative expenses per day, then a straight line to projectedExpense
    const byDay = new Array(daysInMonth + 1).fill(0);
    for (const tx of expenses) byDay[new Date(tx.date).getDate()] += tx.amount;
    const series: MonthProjection['series'] = [];
    let running = 0;
    for (let day = 1; day <= daysElapsed; day++) {
        running += byDay[day];
        series.push({ day, actual: running, projected: running });
    }
    for (let day = daysElapsed + 1; day <= daysInMonth; day++) {
        const share = (day - daysElapsed) / (daysInMonth - daysElapsed);
        series.push({ day, projected: running + (projectedExpense - running) * share });
    }

    return {
        daysElapsed,
        daysInMonth,
        multiplier,
        mustToDate,
        subscriptionsTotal,
        flexToDate,
        projectedFlex,
        projectedExpense,
        revenueToDate,
        incomeBaseline: baseline,
        projectedBalance: revenueToDate + baseline - projectedExpense,
        series,
    };
}
