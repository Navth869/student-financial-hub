Technical Requirements & Development Specification
Project: Student Centric Local-First Financial Hub (PWA)

Role: Solution Architect & Technical Project Manager

Target Audience: Hong Kong University/Tertiary Students

1. Executive Summary & Architecture Overview
Vision & Objective
The Student Financial Hub is a zero-server, privacy-centric Progressive Web Application (PWA) designed for Hong Kong university students. Operating entirely within the user's mobile browser cache, the system eliminates remote database dependencies while delivering local transaction tracking, credit card reward maximization, and automated subscription renewal warnings.

Architecture Topology
Storage Layer: Browser IndexedDB managed through Dexie.js for asynchronous, ACID-compliant local transactions.

Execution Environment: Client-side Single Page Application (SPA) compiled via Next.js (Static Site Generation mode) and deployed on zero-cost static hosting.

Notification Offload: Client-side scheduled HTTP triggers via Webhook/API endpoints (e.g., SendGrid, Mailgun) for external email summaries when native browser push notifications are restricted by the OS.

+-----------------------------------------------------------------------------------+
|                                 USER DEVICE (BROWSER)                             |
|                                                                                   |
|  +----------------------------+             +----------------------------------+  |
|  |     IndexedDB Engine       |             |        React / Next.js SPA       |  |
|  |  (Dexie.js Wrapper Layer)  |             |  (Static Site Generation / PWA)  |  |
|  +-------------+--------------+             +-----------------+----------------+  |
|                |                                              |                   |
|                |             Local Execution Path             |                   |
|                +----------------------------------------------+                   |
|                                       |                                           |
|                                       v                                           |
|                   +---------------------------------------+                       |
|                   |        Local Analytics Engine         |                       |
|                   |  • Time-Series Spend Predictor        |                       |
|                   |  • Rebate Cap Optimization Engine     |                       |
|                   +-------------------+-------------------+                       |
+---------------------------------------|-------------------------------------------+
                                        |
                                        v (Triggered for Fallback Email Alerts)
                   +---------------------------------------+
                   |       Transactional Email API         |
                   |        (SendGrid / Mailgun API)        |
                   +---------------------------------------+
2. Technical Stack & Rules
Core Technologies
Framework: Next.js (App Router, Static Export target output: 'export')

Language: TypeScript (strict: true)

Styling: Tailwind CSS + shadcn/ui (accessible components)

Local Storage Library: dexie & dexie-react-hooks

Icons: lucide-react

Date Manipulation: date-fns

Charts/Analytics: recharts

Architectural Constraints
Zero Remote Database: Under no circumstances should transaction payloads, balances, or card details be transmitted to a remote backend server. All computing must take place locally.

State Management: Reactive local state must be synced directly with IndexedDB using Dexie’s useLiveQuery hooks.

PWA Manifest Settings: Include offline service workers (next-pwa) and manifest settings specifying display: "standalone", orientation: "portrait", and local asset caching.

3. Data Schema Specifications (IndexedDB via Dexie.js)
TypeScript

// lib/db.tsimport Dexie, { Table } from 'dexie';export interface Transaction {
  id?: number;
  type: 'revenue' | 'expense';
  expenseTag?: 'must' | 'flex';
  category: string; // e.g., 'Dining', 'Transport', 'Salary', 'Gift'
  amount: number;
  paymentMethod: string; // e.g., 'Octopus', 'Hang Seng MMPOWER', 'Cash'
  date: string; // ISO 8601 string: YYYY-MM-DDTHH:mm:ss.sssZ
  isPreset: boolean;
}export interface CreditCard {
  id?: number;
  cardName: string; // e.g., 'Hang Seng MMPOWER', 'WeWa Visa'
  statementDate: number; // Day of month (1-31)
  dueDate: number; // Day of month (1-31)
  currentBalance: number;
  creditLimit: number;
  monthlyRebateCap: number; // e.g., 500 for MMPOWER
  currentMonthRebateEarned: number;
}export interface Subscription {
  id?: number;
  serviceName: string; // e.g., 'Spotify', 'iCloud', 'Gym'
  amount: number;
  billingCycle: 'monthly' | 'yearly';
  cardId: number;
  nextBillingDate: string; // YYYY-MM-DD
  isTrial: boolean;
  trialEndDate?: string;
}export interface UserProfile {
  id?: number;
  email: string;
  activeMonthProfile: 'hall_move_in' | 'exam_grind' | 'o_camp' | 'summer_internship';
  spendingArchetype: 'net_positive' | 'balanced' | 'net_negative';
}export class FinancialHubDatabase extends Dexie {
  transactions!: Table<Transaction>;
  creditCards!: Table<CreditCard>;
  subscriptions!: Table<Subscription>;
  userProfile!: Table<UserProfile>;

  constructor() {
    super('HKStudentFinanceDB');
    this.version(1).stores({
      transactions: '++id, type, category, amount, date, expenseTag',
      creditCards: '++id, cardName, dueDate',
      subscriptions: '++id, serviceName, nextBillingDate, cardId',
      userProfile: '++id'
    });
  }
}export const db = new FinancialHubDatabase();
4. Key Functional Features & UI Specifications
Feature A: "Lightning Quick" Input UI
Preset Tap Targets: Top banner featuring configurable one-tap triggers:

[Octopus +HKD 100] -> Auto-logs: Expense, Category: Transport, Amount: 100, Payment: Octopus, Date: Now.

[MTR -HKD 10] -> Auto-logs: Expense, Category: Transport, Amount: 10, Payment: Octopus, Date: Now.

Manual Input Fallback Form:

Dropdown 1 (Type): Revenue | Expense

Dropdown 2 (Tag/Reason): If Expense -> MUST (Food, Rent, Tuition) / FLEX (Entertainment, Shopping).

Input Field (Amount): Numeric keypad input.

Date/Time: Hidden field auto-populating system epoch time (editable via expander).

Feature B: Cashier Maximizer & Rebate Cap Engine
Input Interface: Quick Category Selector (Dining, Online Shopping, Supermarket, Entertainment).

Static Perks Configuration File (/config/card_perks.json):

Hang Seng MMPOWER: 5% to 8% Cash back on Online/Entertainment/Fashion; Monthly extra rebate cap = HKD 500.

PrimeCredit WeWa: 4% Cash back on Travel, Cinema, Karaoke, Theme Parks, or Mobile Payments.  

Mox / HSBC Student Cards: Baseline 1% to 2% default backstops.

Rebate Logic Procedure:

Read selected transaction category and total purchase amount.

Filter active cards from creditCards store in IndexedDB.

Compute potential dollar rebate for top-tier card.

Check if currentMonthRebateEarned + potentialRebate > monthlyRebateCap.

If capped out, select secondary alternative card automatically and display alert badge: "Hang Seng MMPOWER monthly cap reached ($500). Switch to WeWa for 4% via Mobile Payment!"  

Feature C: Subscription Trap & Due-Date Shield
Subscription Alert Logic: Evaluates subscriptions table. If trialEndDate or nextBillingDate is within $X$ days:

Fires browser notification API if permitted.

Dispatches an external email digest API call 3 days prior to renewal.

Due-Date Shield: Calculates precise grace period based on card statement date and due date. Triggers warnings at 10-day, 7-day, and 3-day intervals before interest applies.

Feature D: Lifecycle Expenditure Predictor
Month Profiles:

Hall Move-In Month: Weight = $1.4\times$ Flex Spend.

Exam Grind: Weight = $0.7\times$ Flex Spend.

Orientation Camp: Weight = $1.5\times$ Flex Spend.

Summer Internship: Weight = $0.9\times$ Flex Spend, plus income baseline.

Formula:

$$\text{Projected Expense} = \text{Fixed Must-Expenses} + \left( \frac{\sum \text{Flex-Spend To Date}}{\text{Days Elapsed}} \times \text{Total Days In Month} \times \text{Profile Multiplier} \right)$$
5. Step-by-Step Implementation Roadmap
+-----------------------------------------------------------------------------------+
|                               IMPLEMENTATION ROADMAP                              |
+-----------------------------------------------------------------------------------+
|                                                                                   |
|  PHASE 1: Project Setup & Core Storage Layer                                      |
|  ├── Init Next.js (App Router, SSG, TypeScript, Tailwind CSS)                     |
|  └── Setup Dexie.js Schema & Basic CRUD Utilities                                 |
|                                                                                   |
|  PHASE 2: Transaction Logging Engine & Quick UI                                   |
|  ├── Build Preset Tap-and-Go Logging Buttons                                      |
|  └── Build Full Manual Transaction Entry Form                                     |
|                                                                                   |
|  PHASE 3: Cashier Maximizer & Card Perk Rules                                     |
|  ├── Load Card Rules JSON & Compare Category Rebates                              |
|  └── Implement Monthly Rebate Cap Roll-Over Logic                                 |
|                                                                                   |
|  PHASE 4: Subscription Trap & Payment Due-Date Shield                             |
|  ├── Build Subscription & Card Balance Trackers                                   |
|  └── Add Browser Notifications & Email API Integrations                           |
|                                                                                   |
|  PHASE 5: Student Lifecycle Predictor & Dashboard                                 |
|  ├── Build Profile Selectors & Time-Series Engine                                 |
|  └── Assemble Data Visualizations & Analytics Dashboard                           |
|                                                                                   |
+-----------------------------------------------------------------------------------+
Phase 1: Project Setup & Core Storage Layer
Task 1.1: Initialize Next.js project with App Router, TypeScript, Tailwind CSS, and static export settings (output: 'export').

Task 1.2: Install dexie, dexie-react-hooks, lucide-react, and date-fns.

Task 1.3: Create /lib/db.ts containing the Dexie database initialization, index configurations, and Type Definitions. Write database helper modules for CRUD execution.

Phase 2: Transaction Logging Engine & Quick UI
Task 2.1: Construct the UI for "Tap-and-Go" Preset Buttons (Octopus +100, Transport -10). Write unit handlers to append entries to db.transactions instantly upon click.

Task 2.2: Build the fallback manual logging interface (Revenue/Expense toggle, Must/Flex classification, Category dropdown, Amount field, auto-captured Timestamp).

Task 2.3: Build a real-time transaction history list view displaying itemized records with deletion and edit capabilities.

Phase 3: Cashier Maximizer & Card Perk Rules
Task 3.1: Create /config/card_perks.json mapping HK Student Cards (MMPOWER, WeWa, MPOWER, Mox) to spending categories, percentages, and maximum caps.

Task 3.2: Build the Cashier UI featuring quick-category buttons (Dining, Online, Supermarket, Transport).

Task 3.3: Implement calculateBestCard() utility function. Evaluate monthly cumulative card usage from db.transactions against configured limits to generate primary vs. secondary card recommendations.

Phase 4: Subscription Trap & Payment Due-Date Shield
Task 4.1: Build Subscription Management UI to track recurring bills, free trial expiration dates, and assigned card IDs.

Task 4.2: Build Credit Card Statement Tracker UI (capturing statementDate, dueDate, currentBalance).

Task 4.3: Build notification evaluation engine. Construct a serverless edge route or client API integration (SendGrid/Mailgun) to process and send fallback email alerts for upcoming subscriptions (3 days out) and card statement due dates (10, 7, and 3 days out).

Phase 5: Student Lifecycle Predictor & Dashboard
Task 5.1: Implement "Month Profile" state manager (hall_move_in, exam_grind, o_camp, summer_internship).

Task 5.2: Build time-series prediction function using active month multipliers to compute projected end-of-month balances based on logged must vs. flex transactions.

Task 5.3: Create main Dashboard page using recharts to render monthly cashflow breakdown, card utilization rates, and upcoming payment timelines.

Task 5.4: Configure PWA service worker caching via next-pwa and export static build assets.