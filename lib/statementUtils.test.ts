import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { addDays, format } from 'date-fns';
import { CreditCardPerk, Subscription, Transaction } from './db';
import { evaluateAlerts } from './notificationEngine';
import { calculateShieldAlerts } from './shieldEngine';
import { getStatementPeriod } from './statementUtils';

const ymd = (d: Date) => format(d, 'yyyy-MM-dd');
const card = (dueDayOfMonth: number): CreditCardPerk => ({
    cardName: 'Test Card', isActive: true, minMonthlySpend: 0, monthlyRebateCap: 0, dueDayOfMonth, categories: {},
});

afterEach(() => mock.timers.reset());

test('the due date stays today until the due day is over', () => {
    for (const hour of [0, 15, 23]) {
        assert.equal(ymd(getStatementPeriod(new Date(2026, 11, 20, hour, 59), 20).dueDate), '2026-12-20');
    }
    assert.equal(ymd(getStatementPeriod(new Date(2026, 11, 21), 20).dueDate), '2027-01-20');
});

test('a card due today still raises an alert in the afternoon', () => {
    const [alert] = evaluateAlerts([card(20)], [], new Date(2026, 11, 20, 15));
    assert.equal(alert?.daysRemaining, 0);
    assert.equal(alert.title, 'Test Card payment due today');
});

test('due day 31 is clamped to the end of short months and recovers afterwards', () => {
    assert.equal(ymd(getStatementPeriod(new Date(2026, 1, 10), 31).dueDate), '2026-02-28');
    assert.equal(ymd(getStatementPeriod(new Date(2028, 1, 10), 31).dueDate), '2028-02-29');
    assert.equal(ymd(getStatementPeriod(new Date(2026, 2, 1), 31).dueDate), '2026-03-31');
});

test('consecutive statements leave no gap and no overlap, for every due day', () => {
    for (let dueDay = 1; dueDay <= 31; dueDay++) {
        let period = getStatementPeriod(new Date(2026, 0, 1), dueDay);
        for (let i = 0; i < 36; i++) {
            const next = getStatementPeriod(addDays(period.dueDate, 1), dueDay);
            assert.equal(ymd(next.startDate), ymd(addDays(period.endDate, 1)), `due day ${dueDay}, due ${ymd(next.dueDate)}`);
            period = next;
        }
    }
});

test('charges on the first and last day of a statement are each billed once', () => {
    // Due 20 Dec 2026: the statement runs 24 Oct to 22 Nov.
    mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 1, 12) });
    const sub = (billingDayOfMonth: number, costHKD: number): Subscription => ({
        name: 's', costHKD, billingDayOfMonth, paymentMethod: 'Test Card',
    });
    const tx = (date: Date, amount: number): Transaction => ({
        type: 'expense', category: 'Dining', amount, paymentMethod: 'Test Card', date: date.toISOString(),
    });
    const [alert] = calculateShieldAlerts(
        [card(20)],
        [tx(new Date(2026, 9, 23, 12), 1000), tx(new Date(2026, 9, 24, 12), 1), tx(new Date(2026, 10, 22, 12), 2)],
        [sub(24, 10), sub(22, 20)]
    );
    assert.equal(alert.currentCycleBalance, 33);
});
