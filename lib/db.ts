import Dexie, { Table } from 'dexie';

export interface Transaction {
    id?: number;
    type: 'expense' | 'revenue' | 'transfer';
    expenseTag?: 'must' | 'flex'; // Expenses only; untagged records fall back to category defaults
    category: string;
    amount: number;
    paymentMethod: string;
    targetMethod?: string;
    notes?: string;
    date: string; // ISO String (YYYY-MM-THH:mm:ss.sssZ)
    isPreset?: boolean;
}

export interface CategoryRebate {
    rate: number;
    note: string;
}

export interface CreditCardPerk {
    id?: number;
    cardName: string;
    isActive: boolean;
    minMonthlySpend: number;
    monthlyRebateCap: number;
    selectedPromoCategory?: string;
    promoRateMultiplier?: number;
    dueDayOfMonth?: number; // Payment Due Day (1-31)
    statementClosingDay?: number; // Est. Closing Day (1-31)
    creditLimit?: number; // HKD, used for utilization rate
    categories: {
        [category: string]: CategoryRebate;
    };
}

export interface Subscription {
    id?: number;
    name: string;
    costHKD: number;
    billingDayOfMonth: number;
    paymentMethod: string;
}

export interface CardBillDueDate {
    id?: number;
    cardName: string;
    dueDayOfMonth: number;
}

export type MonthProfile = 'hall_move_in' | 'exam_grind' | 'o_camp' | 'summer_internship';

export interface UserProfile {
    id?: number;
    activeMonthProfile?: MonthProfile; // undefined = normal month (1.0x)
    incomeBaseline?: number; // HKD per month, used by summer_internship
}

export class FinancialHubDatabase extends Dexie {
    transactions!: Table<Transaction>;
    creditCards!: Table<CreditCardPerk>;
    subscriptions!: Table<Subscription>;
    cardBillDueDates!: Table<CardBillDueDate>;
    userProfile!: Table<UserProfile>;

    constructor() {
        super('FinancialHubDB');
        this.version(3).stores({
            transactions: '++id, type, category, paymentMethod, date',
            creditCards: '++id, &cardName, isActive',
            subscriptions: '++id, name',
            cardBillDueDates: '++id, &cardName',
        });
        this.version(4).stores({
            userProfile: '++id',
        });
    }
}

export const db = new FinancialHubDatabase();

// Transaction operations
export async function addTransaction(tx: Omit<Transaction, 'id'>) {
    return await db.transactions.add(tx);
}

export async function deleteTransaction(id: number) {
    return await db.transactions.delete(id);
}

// Subscription operations
export async function addSubscription(sub: Omit<Subscription, 'id'>) {
    return await db.subscriptions.add(sub);
}

export async function updateSubscription(id: number, sub: Partial<Subscription>) {
    return await db.subscriptions.update(id, sub);
}

export async function deleteSubscription(id: number) {
    return await db.subscriptions.delete(id);
}