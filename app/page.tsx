'use client';

import { useState, useEffect, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  addTransaction,
  deleteTransaction,
  addSubscription,
  updateSubscription,
  deleteSubscription,
  CreditCardPerk,
  Subscription,
} from '@/lib/db';
import { getBestCardForCategory } from '@/lib/cardMaximizer';
import { calculateShieldAlerts, summarizeSubscriptions } from '@/lib/shieldEngine';
import { evaluateAlerts, sendBrowserNotifications } from '@/lib/notificationEngine';
import { defaultExpenseTag } from '@/lib/predictor';
import Dashboard from '@/components/Dashboard';
import defaultPerks from '@/config/card_perks.json';
import defaultData from '@/config/defaults.json';
import {
  PlusCircle,
  CreditCard as CreditCardIcon,
  Sparkles,
  Settings,
  X,
  ShieldAlert,
  RefreshCw,
  Calendar,
  Info,
  CheckCircle2,
  Trash2,
  Edit2,
  Bell,
  LayoutDashboard,
} from 'lucide-react';

const EXPENSE_CATEGORIES = [
  'Dining',
  'Transport',
  'Online Shopping',
  'Entertainment',
  'Supermarket',
  'Shopping',
  'Tuition',
];

const REVENUE_CATEGORIES = [
  'Salary / Part-time',
  'Allowance / Grant',
  'Investment / Cash Back',
  'Other Revenue',
];

const TRANSFER_CATEGORIES = [
  'Credit Card Top-up',
  'Octopus Top-up',
  'FPS / Bank Transfer',
];

// Bump when config/card_perks.json changes so existing users get the update.
const PERKS_VERSION = '2026-12-07b';

export default function Home() {
  const transactions =
    useLiveQuery(() => db.transactions.orderBy('date').reverse().toArray()) || [];
  const userCards = useLiveQuery(() => db.creditCards.toArray()) || [];
  const subscriptions = useLiveQuery(() => db.subscriptions.toArray()) || [];

  const [activeTab, setActiveTab] = useState<'maximizer' | 'shield' | 'subs' | 'dashboard'>('maximizer');

  // Seed default data
  useEffect(() => {
    async function seedDatabase() {
      const allCards = await db.creditCards.toArray();
      const seenNames = new Set<string>();

      for (const card of allCards) {
        if (card.cardName && seenNames.has(card.cardName)) {
          if (card.id) await db.creditCards.delete(card.id);
        } else if (card.cardName) {
          seenNames.add(card.cardName);
        }
      }

      // One-time refresh when card_perks.json changes: update perks of existing
      // cards (keeping the user's due day, closing day and credit limit) and
      // deactivate cards that were removed from the list.
      const needsRefresh = localStorage.getItem('perksVersion') !== PERKS_VERSION;

      for (const perk of defaultPerks) {
        const existing = await db.creditCards
          .where('cardName')
          .equals(perk.cardName)
          .first();
        if (existing && needsRefresh && existing.id) {
          await db.creditCards.update(existing.id, {
            ...perk,
            isActive: true,
            dueDayOfMonth: existing.dueDayOfMonth,
            statementClosingDay: existing.statementClosingDay,
            creditLimit: existing.creditLimit,
          });
        }
        if (!existing) {
          await db.creditCards.add({
            ...perk,
            dueDayOfMonth: 20,
          } as CreditCardPerk);
        }
      }

      if (needsRefresh) {
        const current = new Set<string>(defaultPerks.map((p) => p.cardName));
        for (const card of await db.creditCards.toArray()) {
          if (card.id && !current.has(card.cardName)) {
            await db.creditCards.update(card.id, { isActive: false });
          }
        }
        localStorage.setItem('perksVersion', PERKS_VERSION);
      }

      const subCount = await db.subscriptions.count();
      if (subCount === 0) {
        await db.subscriptions.bulkAdd(defaultData.subscriptions as Subscription[]);
      }
    }
    seedDatabase();
  }, []);

  const [selectedCategory, setSelectedCategory] = useState<string>('Online Shopping');
  const [estimatedSpend, setEstimatedSpend] = useState<string>('200');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Settings State
  const [cardPromoSelections, setCardPromoSelections] = useState<{
    [cardId: number]: { category: string; ratePct: number; dueDay: number; creditLimit?: number };
  }>({});

  // Subscription Modal & Form State
  const [isSubModalOpen, setIsSubModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<Subscription | null>(null);
  const [subName, setSubName] = useState('');
  const [subCost, setSubCost] = useState('');
  const [subBillingDay, setSubBillingDay] = useState('1');
  const [subPaymentMethod, setSubPaymentMethod] = useState('Hang Seng MMPOWER');

  // Transaction Form State
  const [type, setType] = useState<'expense' | 'revenue' | 'transfer'>('expense');
  const [category, setCategory] = useState<string>('Dining');
  const [expenseTag, setExpenseTag] = useState<'must' | 'flex'>(defaultExpenseTag('Dining'));
  const [amount, setAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<string>('Hang Seng MMPOWER');
  const targetMethod = 'Octopus'; // transfer destination; the form has no picker for it yet
  const [notes, setNotes] = useState<string>('');

  const spendVal = parseFloat(estimatedSpend) || 0;
  const recommendation = getBestCardForCategory(
    selectedCategory,
    spendVal,
    transactions,
    userCards
  );

  const shieldAlerts = calculateShieldAlerts(userCards, transactions, subscriptions);
  const subSummary = summarizeSubscriptions(subscriptions);

  // Task 4.3: payment alerts (3 days before subscriptions; 10/7/3 days before card due dates)
  const paymentAlerts = evaluateAlerts(userCards, subscriptions);
  const alertKeys = paymentAlerts.map((a) => a.key).join('|');
  // Read permission from the browser; the server-rendered HTML assumes 'default'
  const [, setPermissionRequests] = useState(0);
  const notifPermission = useSyncExternalStore(
    () => () => {},
    (): NotificationPermission | 'unsupported' =>
      'Notification' in window ? Notification.permission : 'unsupported',
    () => 'default' as const
  );

  useEffect(() => {
    if (notifPermission === 'granted') sendBrowserNotifications(paymentAlerts);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when the set of alerts changes
  }, [alertKeys, notifPermission]);

  const handleEnableAlerts = async () => {
    await Notification.requestPermission();
    setPermissionRequests((n) => n + 1); // re-render to pick up the new permission
  };

  const handleOpenSettings = () => {
    const initial: {
      [id: number]: { category: string; ratePct: number; dueDay: number; creditLimit?: number };
    } = {};
    userCards.forEach((c) => {
      if (c.id) {
        const topCat = c.selectedPromoCategory || 'Online Shopping';
        const topRate = c.promoRateMultiplier
          ? c.promoRateMultiplier * 100
          : (c.categories[topCat]?.rate ?? 0.04) * 100;

        initial[c.id] = {
          category: topCat,
          ratePct: topRate,
          dueDay: c.dueDayOfMonth || 20,
          creditLimit: c.creditLimit,
        };
      }
    });
    setCardPromoSelections(initial);
    setIsSettingsOpen(true);
  };

  const handleSaveCardSettings = async (card: CreditCardPerk) => {
    if (!card.id) return;
    const selection = cardPromoSelections[card.id] || {
      category: 'Online Shopping',
      ratePct: 4.0,
      dueDay: 20,
    };
    const chosenCat = selection.category;
    const bonusRate = selection.ratePct / 100;
    const baseRate = 0.004;

    const updatedCategories: CreditCardPerk['categories'] = {};
    EXPENSE_CATEGORIES.forEach((cat) => {
      if (cat === chosenCat) {
        updatedCategories[cat] = {
          rate: bonusRate,
          note: `with extra ${((bonusRate - baseRate) * 100).toFixed(1)}% on ${cat}`,
        };
      } else {
        updatedCategories[cat] = {
          rate: baseRate,
          note: 'General Base Rate (0.4%)',
        };
      }
    });

    await db.creditCards.update(card.id, {
      selectedPromoCategory: chosenCat,
      promoRateMultiplier: bonusRate,
      dueDayOfMonth: selection.dueDay,
      creditLimit: selection.creditLimit,
      categories: updatedCategories,
    });
  };

  const handleOpenSubModal = (sub?: Subscription) => {
    if (sub) {
      setEditingSub(sub);
      setSubName(sub.name);
      setSubCost(sub.costHKD.toString());
      setSubBillingDay(sub.billingDayOfMonth.toString());
      setSubPaymentMethod(sub.paymentMethod);
    } else {
      setEditingSub(null);
      setSubName('');
      setSubCost('');
      setSubBillingDay('1');
      setSubPaymentMethod(userCards[0]?.cardName || 'Hang Seng MMPOWER');
    }
    setIsSubModalOpen(true);
  };

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subName || !subCost) return;

    const subData = {
      name: subName,
      costHKD: parseFloat(subCost),
      billingDayOfMonth: parseInt(subBillingDay),
      paymentMethod: subPaymentMethod,
    };

    if (editingSub && editingSub.id) {
      await updateSubscription(editingSub.id, subData);
    } else {
      await addSubscription(subData);
    }

    setIsSubModalOpen(false);
  };

  const handleDeleteSub = async (id?: number) => {
    if (id) await deleteSubscription(id);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || parseFloat(amount) <= 0) return;

    await addTransaction({
      type,
      expenseTag: type === 'expense' ? expenseTag : undefined,
      category,
      amount: parseFloat(amount),
      paymentMethod,
      targetMethod: type === 'transfer' ? targetMethod : undefined,
      notes: notes.trim() ? notes.trim() : undefined,
      date: new Date().toISOString(),
      isPreset: false,
    });

    setAmount('');
    setNotes('');
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 max-w-md mx-auto pb-24">
      {/* Header */}
      <header className="mb-4 flex justify-between items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-emerald-400">
            Student Financial Hub
          </h1>
          <p className="text-xs text-slate-400">Zero-Server • Privacy First • Shield Engine</p>
        </div>
        <button
          onClick={handleOpenSettings}
          className="p-2 bg-slate-900 border border-slate-800 rounded-xl text-slate-300 hover:text-white transition flex items-center gap-1.5 text-xs font-medium"
        >
          <Settings className="w-4 h-4" />
          <span>Card Settings</span>
        </button>
      </header>

      {/* Tabs */}
      <div className="grid grid-cols-4 gap-1 bg-slate-900 border border-slate-800 p-1 rounded-2xl mb-5">
        <button
          onClick={() => setActiveTab('maximizer')}
          className={`py-1.5 text-[11px] font-semibold rounded-xl flex flex-col items-center justify-center gap-0.5 whitespace-nowrap transition ${activeTab === 'maximizer'
              ? 'bg-indigo-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200'
            }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Maximizer</span>
        </button>
        <button
          onClick={() => setActiveTab('shield')}
          className={`py-1.5 text-[11px] font-semibold rounded-xl flex flex-col items-center justify-center gap-0.5 whitespace-nowrap transition ${activeTab === 'shield'
              ? 'bg-rose-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200'
            }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Due Shield</span>
        </button>
        <button
          onClick={() => setActiveTab('subs')}
          className={`py-1.5 text-[11px] font-semibold rounded-xl flex flex-col items-center justify-center gap-0.5 whitespace-nowrap transition ${activeTab === 'subs'
              ? 'bg-purple-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200'
            }`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Subscriptions</span>
        </button>
        <button
          onClick={() => setActiveTab('dashboard')}
          className={`py-1.5 text-[11px] font-semibold rounded-xl flex flex-col items-center justify-center gap-0.5 whitespace-nowrap transition ${activeTab === 'dashboard'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-400 hover:text-slate-200'
            }`}
        >
          <LayoutDashboard className="w-3.5 h-3.5" />
          <span>Dashboard</span>
        </button>
      </div>

      {/* TAB 1: MAXIMIZER */}
      {activeTab === 'maximizer' && (
        <>
          <section className="mb-6 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/40 border border-indigo-500/30 rounded-2xl p-4 shadow-lg">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase text-indigo-400 tracking-wider">
                <Sparkles className="w-4 h-4 text-indigo-400" />
                <span>Cashier Maximizer</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 mb-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Paying Category</label>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                >
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Amount (HKD)</label>
                <input
                  type="number"
                  value={estimatedSpend}
                  onChange={(e) => setEstimatedSpend(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-xs font-semibold text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-lg">
                  <CreditCardIcon className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">
                    Best Ready Card
                  </span>
                  <span className="text-xs font-bold text-slate-100">{recommendation.bestCard}</span>
                  <span className="text-[11px] text-emerald-300 block">{recommendation.note}</span>
                </div>
              </div>

              <div className="text-right">
                <span className="text-[10px] text-slate-500 block uppercase font-medium">Earn Rebate</span>
                <span className="text-sm font-extrabold text-emerald-400">
                  +HKD ${recommendation.projectedRebateHKD.toFixed(1)}
                </span>
                <span className="text-[10px] text-slate-400 block font-semibold">
                  ({(recommendation.rebateRate * 100).toFixed(1)}%)
                </span>
              </div>
            </div>
          </section>

          {/* Transaction Logging */}
          <section className="mb-6 bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <h2 className="text-sm font-semibold mb-3 text-slate-200">Log Transaction</h2>
            <form onSubmit={handleManualSubmit} className="space-y-3">
              <div className="grid grid-cols-3 gap-1 bg-slate-950 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setType('expense');
                    setCategory(EXPENSE_CATEGORIES[0]);
                    setExpenseTag(defaultExpenseTag(EXPENSE_CATEGORIES[0]));
                  }}
                  className={`py-1.5 text-[11px] font-medium rounded-lg transition ${type === 'expense'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                      : 'text-slate-400'
                    }`}
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setType('revenue');
                    setCategory(REVENUE_CATEGORIES[0]);
                  }}
                  className={`py-1.5 text-[11px] font-medium rounded-lg transition ${type === 'revenue'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      : 'text-slate-400'
                    }`}
                >
                  Revenue
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setType('transfer');
                    setCategory(TRANSFER_CATEGORIES[0]);
                  }}
                  className={`py-1.5 text-[11px] font-medium rounded-lg transition ${type === 'transfer'
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                      : 'text-slate-400'
                    }`}
                >
                  Transfer
                </button>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    if (type === 'expense') setExpenseTag(defaultExpenseTag(e.target.value));
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  {type === 'expense' &&
                    EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  {type === 'revenue' &&
                    REVENUE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  {type === 'transfer' &&
                    TRANSFER_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                </select>
              </div>

              {type === 'expense' && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Must / Flex</label>
                  <div className="grid grid-cols-2 gap-1 bg-slate-950 p-1 rounded-xl">
                    {(['must', 'flex'] as const).map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setExpenseTag(tag)}
                        className={`py-1.5 text-[11px] font-medium rounded-lg transition ${expenseTag === tag
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : 'text-slate-400'
                          }`}
                      >
                        {tag === 'must' ? 'MUST (food, rent, tuition)' : 'FLEX (fun, shopping)'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  {userCards
                    .filter((c) => c.isActive)
                    .map((c) => (
                      <option key={c.id ?? c.cardName} value={c.cardName}>
                        {c.cardName}
                      </option>
                    ))}
                  <option value="Octopus">Octopus</option>
                  <option value="Cash / FPS">Cash / FPS</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Amount (HKD)</label>
                <input
                  type="number"
                  step="0.1"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-sm font-semibold text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                className="w-full bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-semibold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 transition"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Save Transaction</span>
              </button>
            </form>
          </section>

          {/* Recent List */}
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <h2 className="text-sm font-semibold mb-3 text-slate-200">Recent Transactions</h2>
            {transactions.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-4">No transactions logged yet.</p>
            ) : (
              <div className="space-y-2">
                {transactions.slice(0, 10).map((tx) => (
                  <div
                    key={tx.id}
                    className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-100">{tx.category}</span>
                        <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-md">
                          {tx.paymentMethod}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500 block mt-1">
                        {new Date(tx.date).toLocaleString('en-HK', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`font-extrabold ${tx.type === 'expense'
                            ? 'text-rose-400'
                            : tx.type === 'revenue'
                              ? 'text-emerald-400'
                              : 'text-sky-400'
                          }`}
                      >
                        {tx.type === 'expense' ? '-' : '+'}HKD ${tx.amount.toFixed(1)}
                      </span>
                      <button
                        onClick={() => deleteTransaction(tx.id!)}
                        className="text-slate-500 hover:text-rose-400 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* TAB 2: DUE SHIELD */}
      {activeTab === 'shield' && (
        <section className="space-y-4">
          <div className="bg-slate-900 border border-rose-500/30 rounded-2xl p-4 shadow-lg">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-rose-400">
                <ShieldAlert className="w-5 h-5" />
                <h2 className="text-sm font-bold">Payment Due-Date Shield</h2>
              </div>
              <button
                onClick={handleOpenSettings}
                className="text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-1 rounded-lg font-semibold flex items-center gap-1"
              >
                <Calendar className="w-3 h-3" />
                Set Due Days
              </button>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 mb-4 text-[11px] text-slate-400 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-slate-300">
                <Info className="w-3.5 h-3.5 text-indigo-400" />
                <span>Hong Kong Card Rules of Thumb</span>
              </div>
              <p>
                Statement closing dates occur approximately 28 days before your payment due date. Billed subscriptions and logged purchases before statement cutoff are included in your Current Owed amount.
              </p>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 mb-4 text-[11px] space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-bold text-slate-300">
                  <Bell className="w-3.5 h-3.5 text-amber-400" />
                  <span>Payment Alerts</span>
                </div>
                {notifPermission === 'default' && (
                  <button
                    onClick={handleEnableAlerts}
                    className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-1 rounded-lg font-semibold"
                  >
                    Enable Browser Alerts
                  </button>
                )}
                {notifPermission === 'granted' && <span className="text-[10px] text-emerald-400">Browser alerts on</span>}
                {notifPermission === 'denied' && <span className="text-[10px] text-rose-400">Blocked in browser settings</span>}
                {notifPermission === 'unsupported' && <span className="text-[10px] text-slate-500">Not supported here</span>}
              </div>
              {paymentAlerts.length === 0 ? (
                <p className="text-slate-500">No payments in the alert window.</p>
              ) : (
                paymentAlerts.map((a) => (
                  <div key={a.key} className="flex justify-between gap-2">
                    <span className={a.daysRemaining <= 3 ? 'text-rose-300 font-semibold' : 'text-slate-300'}>{a.title}</span>
                    <span className="text-slate-500 text-right">{a.body}</span>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-3">
              {shieldAlerts.map((alert) => (
                <div
                  key={alert.cardName}
                  className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-bold text-slate-100 block">{alert.cardName}</span>
                      <span className="text-[10px] text-slate-400">
                        Due: Day {alert.dueDayOfMonth} ({alert.nextDueDateFormatted})
                      </span>
                    </div>
                    <div className="text-right">
                      <span
                        className={`font-extrabold text-sm block ${alert.isUrgent ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                      >
                        {alert.daysRemaining} Days Left
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-900 grid grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-slate-900/80 p-2 rounded-lg">
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">
                        Est. Statement Closing
                      </span>
                      <span className="text-slate-300 font-semibold">
                        ~{alert.estimatedClosingDateFormatted}
                      </span>
                    </div>
                    <div className="bg-slate-900/80 p-2 rounded-lg">
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">
                        Current Owed
                      </span>
                      <span className="text-rose-300 font-bold">
                        HKD ${alert.currentCycleBalance.toFixed(1)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: SUBSCRIPTIONS */}
      {activeTab === 'subs' && (
        <section className="space-y-4">
          <div className="bg-slate-900 border border-purple-500/30 rounded-2xl p-4 shadow-lg">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-purple-400">
                <RefreshCw className="w-5 h-5" />
                <h2 className="text-sm font-bold">Subscriptions</h2>
              </div>
              <button
                onClick={() => handleOpenSubModal()}
                className="text-xs font-bold text-purple-200 bg-purple-600 hover:bg-purple-500 px-3 py-1.5 rounded-xl flex items-center gap-1 transition"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>Add Sub</span>
              </button>
            </div>

            <div className="flex items-center justify-between bg-slate-950 border border-slate-800 p-3 rounded-xl mb-3">
              <span className="text-xs text-slate-400 font-medium">Total Monthly Commitment</span>
              <span className="text-sm font-extrabold text-purple-300">
                HKD ${subSummary.totalMonthlyCostHKD.toFixed(0)} / mo
              </span>
            </div>

            <div className="space-y-2">
              {subscriptions.map((sub) => (
                <div
                  key={sub.id}
                  className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-200 block">{sub.name}</span>
                    <span className="text-[11px] text-slate-400">
                      Day {sub.billingDayOfMonth} • {sub.paymentMethod}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-extrabold text-purple-300">
                      HKD ${sub.costHKD}
                    </span>
                    <button
                      onClick={() => handleOpenSubModal(sub)}
                      className="text-slate-400 hover:text-indigo-300 transition"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteSub(sub.id)}
                      className="text-slate-400 hover:text-rose-400 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* TAB 4: DASHBOARD */}
      {activeTab === 'dashboard' && (
        <Dashboard transactions={transactions} cards={userCards} subscriptions={subscriptions} />
      )}

      {/* Subscription Edit/Add Modal */}
      {isSubModalOpen && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md p-4 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-purple-400" />
                {editingSub ? 'Modify Subscription' : 'Add New Subscription'}
              </h2>
              <button
                onClick={() => setIsSubModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSubscription} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Service Name</label>
                <input
                  type="text"
                  placeholder="e.g. Spotify, iCloud, Netflix"
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-slate-100 focus:outline-none focus:border-purple-500"
                  required
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Monthly Cost (HKD)</label>
                <input
                  type="number"
                  step="0.1"
                  placeholder="0.00"
                  value={subCost}
                  onChange={(e) => setSubCost(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-slate-100 focus:outline-none focus:border-purple-500"
                  required
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Charge Date (Day of Month)</label>
                <select
                  value={subBillingDay}
                  onChange={(e) => setSubBillingDay(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-slate-100 focus:outline-none focus:border-purple-500"
                >
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
                    <option key={day} value={day}>
                      Day {day}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Linked Payment Card</label>
                <select
                  value={subPaymentMethod}
                  onChange={(e) => setSubPaymentMethod(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-slate-100 focus:outline-none focus:border-purple-500"
                >
                  {userCards
                    .filter((c) => c.isActive)
                    .map((c) => (
                      <option key={c.id ?? c.cardName} value={c.cardName}>
                        {c.cardName}
                      </option>
                    ))}
                  <option value="Octopus">Octopus</option>
                  <option value="Cash / FPS">Cash / FPS</option>
                </select>
              </div>

              <button
                type="submit"
                className="w-full bg-purple-600 hover:bg-purple-500 text-white font-semibold py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition mt-4"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Save Subscription</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {isSettingsOpen && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md max-h-[85vh] overflow-y-auto p-4">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <Settings className="w-4 h-4 text-indigo-400" />
                Card Settings & Rewards
              </h2>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              {userCards.map((card) => {
                const currentSelection = cardPromoSelections[card.id!] || {
                  category: 'Online Shopping',
                  ratePct: 4.0,
                  dueDay: card.dueDayOfMonth || 20,
                };

                // Fixed 28 days prior calculation
                const dueDayVal = currentSelection.dueDay;
                const estClosingDay = dueDayVal > 28 ? dueDayVal - 28 : dueDayVal + 31 - 28;

                return (
                  <div
                    key={card.id ?? card.cardName}
                    className="bg-slate-950 border border-slate-800 rounded-xl p-3"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-200">
                        {card.cardName}
                      </span>
                    </div>

                    {card.isActive && (
                      <div className="mt-3 space-y-3 pt-2 border-t border-slate-900 text-xs">
                        <div>
                          <label className="block text-[11px] text-rose-300 mb-1 font-medium">
                            Monthly Due Day:
                          </label>
                          <select
                            value={currentSelection.dueDay}
                            onChange={(e) =>
                              setCardPromoSelections({
                                ...cardPromoSelections,
                                [card.id!]: {
                                  ...currentSelection,
                                  dueDay: parseInt(e.target.value),
                                },
                              })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-xs text-slate-200 focus:outline-none focus:border-rose-500"
                          >
                            {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
                              <option key={day} value={day}>
                                Day {day}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Read-Only Est. Statement Closing Day */}
                        <div>
                          <label className="block text-[11px] text-sky-300 mb-1 font-medium">
                            Est. Statement Closing Day:
                          </label>
                          <div className="w-full bg-slate-900/60 border border-slate-800 rounded-xl p-2 text-xs text-slate-400 font-medium cursor-not-allowed">
                            Day {estClosingDay} (Fixed 28 days prior)
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] text-amber-300 mb-1 font-medium">
                            Credit Limit (HKD):
                          </label>
                          <input
                            type="number"
                            min="0"
                            placeholder="e.g. 10000"
                            value={currentSelection.creditLimit ?? ''}
                            onChange={(e) =>
                              setCardPromoSelections({
                                ...cardPromoSelections,
                                [card.id!]: {
                                  ...currentSelection,
                                  creditLimit: parseFloat(e.target.value) || undefined,
                                },
                              })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-xs font-semibold text-slate-100 focus:outline-none focus:border-amber-500"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] text-indigo-300 mb-1 font-medium">
                            Promotional Category:
                          </label>
                          <select
                            value={currentSelection.category}
                            onChange={(e) =>
                              setCardPromoSelections({
                                ...cardPromoSelections,
                                [card.id!]: {
                                  ...currentSelection,
                                  category: e.target.value,
                                },
                              })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                          >
                            {EXPENSE_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] text-emerald-300 mb-1 font-medium">
                            Custom Rebate Rate (%):
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            max="100"
                            value={currentSelection.ratePct}
                            onChange={(e) =>
                              setCardPromoSelections({
                                ...cardPromoSelections,
                                [card.id!]: {
                                  ...currentSelection,
                                  ratePct: parseFloat(e.target.value) || 0,
                                },
                              })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2 text-xs font-semibold text-slate-100 focus:outline-none focus:border-emerald-500"
                          />
                        </div>

                        <button
                          onClick={() => handleSaveCardSettings(card)}
                          className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 transition"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Save Settings</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}