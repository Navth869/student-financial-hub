import { CreditCardPerk, Transaction } from './db';

export interface CardRecommendation {
  bestCard: string;
  rebateRate: number;
  projectedRebateHKD: number;
  note: string;
  fallbackNotice?: string;
  potentialCards: Array<{
    cardName: string;
    rebateRate: number;
    projectedRebateHKD: number;
    minMonthlySpend: number;
    currentSpend: number;
    note: string;
  }>;
}

export function getCardMonthlyTotalSpend(
  cardName: string,
  transactions: Transaction[]
): number {
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  return transactions
    .filter((tx) => {
      if (tx.paymentMethod !== cardName) return false;
      const txDate = new Date(tx.date);
      return (
        txDate.getMonth() === currentMonth &&
        txDate.getFullYear() === currentYear
      );
    })
    .reduce((sum, tx) => sum + tx.amount, 0);
}

export function calculateCurrentMonthRebate(
  card: CreditCardPerk,
  transactions: Transaction[]
): number {
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  const monthlyTxs = transactions.filter((tx) => {
    if (tx.paymentMethod !== card.cardName) return false;
    const txDate = new Date(tx.date);
    return (
      txDate.getMonth() === currentMonth &&
      txDate.getFullYear() === currentYear
    );
  });

  const currentTotalSpend = monthlyTxs.reduce((sum, tx) => sum + tx.amount, 0);
  const minSpendMet = currentTotalSpend >= card.minMonthlySpend;

  let totalRebate = 0;
  for (const tx of monthlyTxs) {
    if (tx.type !== 'expense') continue;
    const catInfo = card.categories[tx.category];
    const rate = minSpendMet && catInfo ? catInfo.rate : 0.004; // 0.4% base fallback
    totalRebate += tx.amount * rate;
  }

  return Math.min(totalRebate, card.monthlyRebateCap);
}

export function getBestCardForCategory(
  category: string,
  amount: number,
  transactions: Transaction[],
  cards: CreditCardPerk[]
): CardRecommendation {
  const activeCards = cards.filter((c) => c.isActive);

  if (activeCards.length === 0) {
    return {
      bestCard: 'Cash / Octopus',
      rebateRate: 0,
      projectedRebateHKD: 0,
      note: 'No active credit cards configured.',
      potentialCards: [],
    };
  }

  let bestActiveCardName = 'Cash / Octopus';
  let bestActiveRate = 0;
  let bestActiveNote = 'Standard Payment';

  const potentialCards: CardRecommendation['potentialCards'] = [];

  for (const card of activeCards) {
    const currentSpend = getCardMonthlyTotalSpend(card.cardName, transactions);
    const minSpendMet = currentSpend >= card.minMonthlySpend;
    const catInfo = card.categories[category] || {
      rate: 0.004,
      note: 'Base rate',
    };

    if (minSpendMet) {
      if (catInfo.rate > bestActiveRate) {
        bestActiveRate = catInfo.rate;
        bestActiveCardName = card.cardName;
        bestActiveNote = catInfo.note || `${(catInfo.rate * 100).toFixed(1)}% Rebate`;
      }
    } else {
      // If min spend is NOT met, evaluate as potential card
      if (catInfo.rate > bestActiveRate) {
        potentialCards.push({
          cardName: card.cardName,
          rebateRate: catInfo.rate,
          projectedRebateHKD: amount * catInfo.rate,
          minMonthlySpend: card.minMonthlySpend,
          currentSpend: currentSpend,
          note: catInfo.note || `${(catInfo.rate * 100).toFixed(1)}% Rebate`,
        });
      }
    }
  }

  // Sort potential cards from highest rebate rate to lowest
  potentialCards.sort((a, b) => b.rebateRate - a.rebateRate);

  return {
    bestCard: bestActiveCardName,
    rebateRate: bestActiveRate,
    projectedRebateHKD: amount * bestActiveRate,
    note: bestActiveNote,
    potentialCards: potentialCards.filter((p) => p.rebateRate > bestActiveRate),
  };
}