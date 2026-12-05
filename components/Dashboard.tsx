'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { addDays, differenceInCalendarDays, format, isSameMonth, subMonths } from 'date-fns';
import {
    Bar,
    BarChart,
    CartesianGrid,
    Legend,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { CalendarClock, Gauge, LineChart as LineChartIcon, Wallet } from 'lucide-react';
import { db, CreditCardPerk, MonthProfile, Subscription, Transaction } from '@/lib/db';
import { MONTH_PROFILES, expenseTagOf, projectMonth } from '@/lib/predictor';
import { nextBillingDate } from '@/lib/notificationEngine';
import { calculateShieldAlerts } from '@/lib/shieldEngine';
import { getStatementPeriod } from '@/lib/statementUtils';

const PROFILE_ID = 1; // single-row settings table
const AXIS = { fontSize: 10, fill: '#94a3b8' };
const TOOLTIP = {
    contentStyle: { background: '#0f172a', border: '1px solid #334155', fontSize: 11 },
    formatter: (v: unknown) => `HKD ${Number(v).toFixed(0)}`,
};
const hkd = (v: number) => `HKD ${v.toLocaleString('en-HK', { maximumFractionDigits: 0 })}`;

interface Props {
    transactions: Transaction[];
    cards: CreditCardPerk[];
    subscriptions: Subscription[];
}

export default function Dashboard({ transactions, cards, subscriptions }: Props) {
    const profile = useLiveQuery(() => db.userProfile.get(PROFILE_ID));
    const now = new Date();

    // Task 5.1: month profile state, persisted in IndexedDB
    const saveProfile = (patch: { activeMonthProfile?: MonthProfile; incomeBaseline?: number }) =>
        db.userProfile.put({ ...profile, ...patch, id: PROFILE_ID });

    // Task 5.2: projected end-of-month balance
    const p = projectMonth(
        transactions,
        subscriptions,
        profile?.activeMonthProfile,
        profile?.incomeBaseline ?? 0,
        now
    );

    // Task 5.3a: monthly cashflow, last 6 months
    const cashflow = Array.from({ length: 6 }, (_, i) => {
        const month = subMonths(now, 5 - i);
        const txs = transactions.filter((tx) => isSameMonth(new Date(tx.date), month));
        const total = (pred: (tx: Transaction) => boolean) =>
            txs.filter(pred).reduce((s, tx) => s + tx.amount, 0);
        return {
            month: format(month, 'MMM'),
            Revenue: total((tx) => tx.type === 'revenue'),
            Must: total((tx) => tx.type === 'expense' && expenseTagOf(tx) === 'must'),
            Flex: total((tx) => tx.type === 'expense' && expenseTagOf(tx) === 'flex'),
        };
    });

    // Task 5.3b: card utilization = current cycle balance / credit limit
    const utilization = calculateShieldAlerts(cards, transactions, subscriptions).map((a) => {
        const limit = cards.find((c) => c.cardName === a.cardName)?.creditLimit;
        return { card: a.cardName, balance: a.currentCycleBalance, limit, rate: limit ? a.currentCycleBalance / limit : undefined };
    });

    // Task 5.3c: upcoming payments in the next 30 days
    const horizon = addDays(now, 30);
    const timeline = [
        ...subscriptions.map((s) => ({
            label: s.name,
            detail: `${hkd(s.costHKD)} · ${s.paymentMethod}`,
            date: nextBillingDate(s.billingDayOfMonth, now),
            kind: 'Subscription',
        })),
        ...cards
            .filter((c) => c.isActive)
            .map((c) => ({
                label: `${c.cardName} payment`,
                detail: 'Card statement due',
                date: getStatementPeriod(now, c.dueDayOfMonth || 20).dueDate,
                kind: 'Card due',
            })),
    ]
        .filter((e) => e.date <= horizon)
        .sort((a, b) => a.date.getTime() - b.date.getTime());

    return (
        <section className="space-y-4">
            {/* Month profile + projection */}
            <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-4 shadow-lg space-y-3">
                <div className="flex items-center gap-2 text-emerald-400">
                    <Wallet className="w-5 h-5" />
                    <h2 className="text-sm font-bold">Lifecycle Predictor</h2>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Month Profile</label>
                        <select
                            value={profile?.activeMonthProfile ?? ''}
                            onChange={(e) =>
                                saveProfile({ activeMonthProfile: (e.target.value || undefined) as MonthProfile | undefined })
                            }
                            className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-slate-200 focus:outline-none focus:border-emerald-500"
                        >
                            <option value="">Normal Month (1.0x)</option>
                            {(Object.keys(MONTH_PROFILES) as MonthProfile[]).map((k) => (
                                <option key={k} value={k}>
                                    {MONTH_PROFILES[k].label} ({MONTH_PROFILES[k].multiplier}x)
                                </option>
                            ))}
                        </select>
                    </div>
                    {profile?.activeMonthProfile === 'summer_internship' && (
                        <div>
                            <label className="block text-[11px] text-slate-400 mb-1">Internship Income / mo</label>
                            <input
                                type="number"
                                value={profile.incomeBaseline ?? ''}
                                placeholder="0"
                                onChange={(e) => saveProfile({ incomeBaseline: parseFloat(e.target.value) || 0 })}
                                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 font-semibold text-slate-200 focus:outline-none focus:border-emerald-500"
                            />
                        </div>
                    )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <Stat label="Projected Expense" value={hkd(p.projectedExpense)} tone="text-rose-300" />
                    <Stat
                        label="Projected Balance"
                        value={hkd(p.projectedBalance)}
                        tone={p.projectedBalance >= 0 ? 'text-emerald-300' : 'text-rose-400'}
                    />
                    <Stat label="Fixed Must (incl. subs)" value={hkd(p.mustToDate + p.subscriptionsTotal)} />
                    <Stat label={`Flex to date → month (${p.multiplier}x)`} value={`${hkd(p.flexToDate)} → ${hkd(p.projectedFlex)}`} />
                </div>
                <p className="text-[10px] text-slate-500">
                    Day {p.daysElapsed} of {p.daysInMonth}. Revenue this month {hkd(p.revenueToDate)}
                    {p.incomeBaseline > 0 && ` + internship ${hkd(p.incomeBaseline)}`}.
                </p>

                <div className="h-40">
                    <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={p.series} margin={{ top: 5, right: 5, left: -15, bottom: 0 }}>
                            <CartesianGrid stroke="#1e293b" />
                            <XAxis dataKey="day" tick={AXIS} />
                            <YAxis tick={AXIS} />
                            <Tooltip {...TOOLTIP} labelFormatter={(d) => `Day ${d}`} />
                            <Line dataKey="projected" name="Projected" stroke="#64748b" strokeDasharray="4 3" dot={false} />
                            <Line dataKey="actual" name="Logged spend" stroke="#34d399" strokeWidth={2} dot={false} />
                        </LineChart>
                    </ResponsiveContainer>
                </div>
            </div>

            {/* Monthly cashflow */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-sky-400">
                    <LineChartIcon className="w-5 h-5" />
                    <h2 className="text-sm font-bold">Monthly Cashflow</h2>
                </div>
                <div className="h-44">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={cashflow} margin={{ top: 5, right: 5, left: -15, bottom: 0 }}>
                            <CartesianGrid stroke="#1e293b" />
                            <XAxis dataKey="month" tick={AXIS} />
                            <YAxis tick={AXIS} />
                            <Tooltip {...TOOLTIP} cursor={{ fill: '#1e293b' }} />
                            <Legend wrapperStyle={{ fontSize: 10 }} />
                            <Bar dataKey="Revenue" fill="#34d399" />
                            <Bar dataKey="Must" stackId="exp" fill="#f43f5e" />
                            <Bar dataKey="Flex" stackId="exp" fill="#a78bfa" />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </div>

            {/* Card utilization */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-amber-400">
                    <Gauge className="w-5 h-5" />
                    <h2 className="text-sm font-bold">Card Utilization</h2>
                </div>
                {utilization.map((u) => (
                    <div key={u.card} className="text-[11px] space-y-1">
                        <div className="flex justify-between">
                            <span className="font-semibold text-slate-200">{u.card}</span>
                            <span className="text-slate-400">
                                {u.rate !== undefined
                                    ? `${hkd(u.balance)} / ${hkd(u.limit!)} (${(u.rate * 100).toFixed(1)}%)`
                                    : `${hkd(u.balance)} · set credit limit in Card Settings`}
                            </span>
                        </div>
                        <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                            <div
                                className={`h-full ${u.rate !== undefined && u.rate > 0.3 ? 'bg-rose-500' : 'bg-amber-400'}`}
                                style={{ width: `${Math.min(100, (u.rate ?? 0) * 100)}%` }}
                            />
                        </div>
                    </div>
                ))}
            </div>

            {/* Upcoming payments */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-purple-400">
                    <CalendarClock className="w-5 h-5" />
                    <h2 className="text-sm font-bold">Upcoming Payments (30 days)</h2>
                </div>
                {timeline.length === 0 && <p className="text-xs text-slate-500">Nothing due in the next 30 days.</p>}
                <ol className="border-l border-slate-700 ml-1.5 space-y-3">
                    {timeline.map((e) => {
                        const days = differenceInCalendarDays(e.date, now);
                        return (
                            <li key={`${e.kind}-${e.label}`} className="pl-3 relative text-[11px]">
                                <span
                                    className={`absolute -left-[5px] top-1 w-2.5 h-2.5 rounded-full ${days <= 3 ? 'bg-rose-500' : 'bg-purple-400'}`}
                                />
                                <div className="flex justify-between">
                                    <span className="font-semibold text-slate-200">{e.label}</span>
                                    <span className={days <= 3 ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                                        {format(e.date, 'd MMM')} · {days === 0 ? 'today' : `${days}d`}
                                    </span>
                                </div>
                                <span className="text-slate-500">
                                    {e.kind} · {e.detail}
                                </span>
                            </li>
                        );
                    })}
                </ol>
            </div>
        </section>
    );
}

function Stat({ label, value, tone = 'text-slate-200' }: { label: string; value: string; tone?: string }) {
    return (
        <div className="bg-slate-950 border border-slate-800 p-2 rounded-lg">
            <span className="text-slate-500 block text-[10px] uppercase font-bold">{label}</span>
            <span className={`font-bold ${tone}`}>{value}</span>
        </div>
    );
}
