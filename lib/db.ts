import Dexie, { Table } from 'dexie';

export interface Transaction {
    id?: number;
    type: 'expense' | 'revenue' | 'transfer';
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

export class FinancialHubDatabase extends Dexie {
    transactions!: Table<Transaction>;
    creditCards!: Table<CreditCardPerk>;
    subscriptions!: Table<Subscription>;
    cardBillDueDates!: Table<CardBillDueDate>;

    constructor() {
        super('FinancialHubDB');
        this.version(3).stores({
            transactions: '++id, type, category, paymentMethod, date',
            creditCards: '++id, &cardName, isActive',
            subscriptions: '++id, name',
            cardBillDueDates: '++id, &cardName',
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