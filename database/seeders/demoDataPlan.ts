// Demo data for README screenshots. This file only BUILDS the plan: plain
// objects keyed by name, no database access, so it can be checked on its own
// (running balances, holdings) without an emulator. database/seeders/demoData.ts
// resolves the names to ids and writes it through the app's normal insert
// paths.
//
// Everything is relative to `today`, so the charts always end on the day the
// seed runs and nothing is ever future-dated (every write path refuses that).
// Amounts are deterministic: same `today`, same data.
import { formatDbDate } from '@/utils/dbDate';

export type DemoCurrencyCode = 'IDR' | 'USD';
export type DemoAccountKey = 'bca' | 'amex' | 'wallet';
export type DemoInvestmentKey = 'gold' | 'btc' | 'nvda' | 'amd';

export interface DemoAccountPlan {
    key: DemoAccountKey;
    name: string;
    currencyCode: DemoCurrencyCode;
    // Minor units, as of startDate.
    openingBalance: number;
}

export interface DemoInvestmentPlan {
    key: DemoInvestmentKey;
    name: string;
    currencyCode: DemoCurrencyCode;
    // Looked up by name; falls back to "General" if the user renamed it.
    categoryName: string;
    unit: string;
    quantityDecimals: number;
    // Scaled by quantityDecimals. 0 = created empty (first buy comes later).
    openingQuantity: number;
    // Minor units x 10^4. 0 when openingQuantity is 0.
    openingUnitValue: number;
}

export interface DemoTransactionPlan {
    account: DemoAccountKey;
    categoryName: string;
    isIncome: boolean;
    amount: number;
    description: string;
    date: string;
}

export interface DemoTransferPlan {
    from: DemoAccountKey;
    to: DemoAccountKey;
    fromAmount: number;
    toAmount: number;
    description: string;
    date: string;
}

export interface DemoTradePlan {
    account: DemoAccountKey;
    investment: DemoInvestmentKey;
    isBuy: boolean;
    quantity: number;
    unitValue: number;
    fees: number;
    description: string;
    date: string;
}

// A price update: an adjustment with no quantity change.
export interface DemoPricePlan {
    investment: DemoInvestmentKey;
    unitValue: number;
    date: string;
}

export interface DemoPlan {
    startDate: string;
    accounts: DemoAccountPlan[];
    investments: DemoInvestmentPlan[];
    transactions: DemoTransactionPlan[];
    transfers: DemoTransferPlan[];
    trades: DemoTradePlan[];
    prices: DemoPricePlan[];
}

// Months of history, counting the current (partial) month. Twelve so the
// YTD and 1Y chart ranges are filled rather than half empty.
const DEMO_MONTHS = 12;

// IDR has no minor unit (NumberToBasic 1); USD has cents. Unit values carry
// 4 extra decimals on top of the minor unit (utils/investmentNumbers).
const idr = (rupiah: number): number => Math.round(rupiah);
const usd = (dollars: number): number => Math.round(dollars * 100);
const UNIT_VALUE_SCALE = 10_000;
const idrUnitValue = (rupiah: number): number => idr(rupiah) * UNIT_VALUE_SCALE;
const usdUnitValue = (dollars: number): number => usd(dollars) * UNIT_VALUE_SCALE;

// Small deterministic PRNG (mulberry32) so amounts vary but reproduce.
const createRandom = (seed: number) => {
    let state = seed >>> 0;
    return (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

// Monthly price anchors: one per month start, plus one for today. Prices in
// between are interpolated, so trades and price updates sit on one curve.
// DEMO_MONTHS + 1 values each.
const priceAnchors: Record<DemoInvestmentKey, number[]> = {
    gold: [2_105_000, 2_148_000, 2_131_000, 2_196_000, 2_240_000, 2_285_000, 2_342_000, 2_318_000, 2_406_000, 2_471_000, 2_452_000, 2_506_000, 2_538_000],
    btc: [1_412_000_000, 1_468_000_000, 1_521_000_000, 1_475_000_000, 1_389_000_000, 1_446_000_000, 1_548_000_000, 1_612_000_000, 1_583_000_000, 1_701_000_000, 1_655_000_000, 1_690_000_000, 1_728_000_000],
    nvda: [158.3, 162.75, 169.4, 165.2, 171.4, 178.9, 186.2, 181.05, 192.6, 188.3, 194.1, 191.45, 196.75],
    amd: [142.6, 149.3, 155.8, 158.2, 166.75, 171.2, 189.4, 211.3, 203.85, 219.6, 208.4, 221.9, 226.1],
};

const priceRounding: Record<DemoInvestmentKey, number> = {
    gold: 1_000,
    btc: 100_000,
    nvda: 0.01,
    amd: 0.01,
};

export const buildDemoPlan = (now: Date = new Date()): DemoPlan => {
    // Local calendar days throughout (see utils/dbDate): never toISOString.
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayTime = today.getTime();
    const firstMonth = new Date(today.getFullYear(), today.getMonth() - (DEMO_MONTHS - 1), 1);
    const startDate = formatDbDate(firstMonth);
    const random = createRandom(20261210);

    // Day `day` of month index `month` (0 = first month), or null if that day
    // has not happened yet. Days stay <= 28 so every month has them.
    const dayOf = (month: number, day: number): Date | null => {
        const date = new Date(firstMonth.getFullYear(), firstMonth.getMonth() + month, day);
        return date.getTime() <= todayTime ? date : null;
    };

    const between = (min: number, max: number, step: number): number =>
        Math.round((min + random() * (max - min)) / step) * step;

    // Anchor dates: each month start, then today unless today IS the last
    // month start.
    const anchorDates: Date[] = Array.from({ length: DEMO_MONTHS }, (_, month) =>
        new Date(firstMonth.getFullYear(), firstMonth.getMonth() + month, 1)
    );
    if (anchorDates[anchorDates.length - 1].getTime() < todayTime) {
        anchorDates.push(today);
    }

    const priceOn = (investment: DemoInvestmentKey, date: Date): number => {
        const anchors = priceAnchors[investment];
        const time = date.getTime();
        let value = anchors[anchorDates.length - 1];
        for (let index = 0; index < anchorDates.length - 1; index += 1) {
            const from = anchorDates[index].getTime();
            const to = anchorDates[index + 1].getTime();
            if (time >= from && time <= to) {
                const ratio = to === from ? 0 : (time - from) / (to - from);
                value = anchors[index] + (anchors[index + 1] - anchors[index]) * ratio;
                break;
            }
        }
        const step = priceRounding[investment];
        return Math.round(value / step) * step;
    };

    const unitValueOn = (investment: DemoInvestmentKey, date: Date): number => {
        const price = priceOn(investment, date);
        return investment === 'gold' || investment === 'btc' ? idrUnitValue(price) : usdUnitValue(price);
    };

    const accounts: DemoAccountPlan[] = [
        { key: 'bca', name: 'BCA Platinum', currencyCode: 'IDR', openingBalance: idr(62_500_000) },
        { key: 'amex', name: 'American Express Black', currencyCode: 'USD', openingBalance: usd(2_850) },
        { key: 'wallet', name: 'Wallet', currencyCode: 'IDR', openingBalance: idr(650_000) },
    ];

    const investments: DemoInvestmentPlan[] = [
        {
            key: 'gold',
            name: 'Gold',
            currencyCode: 'IDR',
            categoryName: 'Precious Metals',
            unit: 'gram',
            quantityDecimals: 2,
            openingQuantity: 1_000, // 10.00 g held as of the start
            openingUnitValue: unitValueOn('gold', firstMonth),
        },
        {
            key: 'btc',
            name: 'Bitcoin',
            currencyCode: 'IDR',
            categoryName: 'Crypto',
            unit: 'BTC',
            quantityDecimals: 8,
            openingQuantity: 0,
            openingUnitValue: 0,
        },
        {
            key: 'nvda',
            name: 'NVDA',
            currencyCode: 'USD',
            categoryName: 'Stocks',
            unit: 'share',
            quantityDecimals: 0,
            openingQuantity: 4,
            openingUnitValue: unitValueOn('nvda', firstMonth),
        },
        {
            key: 'amd',
            name: 'AMD',
            currencyCode: 'USD',
            categoryName: 'Stocks',
            unit: 'share',
            quantityDecimals: 0,
            openingQuantity: 0,
            openingUnitValue: 0,
        },
    ];

    const transactions: DemoTransactionPlan[] = [];
    const transfers: DemoTransferPlan[] = [];
    const trades: DemoTradePlan[] = [];

    const addTransaction = (
        account: DemoAccountKey,
        month: number,
        day: number,
        categoryName: string,
        isIncome: boolean,
        amount: number,
        description: string
    ) => {
        const date = dayOf(month, day);
        if (date) {
            transactions.push({ account, categoryName, isIncome, amount, description, date: formatDbDate(date) });
        }
    };

    const addTransfer = (
        from: DemoAccountKey,
        to: DemoAccountKey,
        month: number,
        day: number,
        fromAmount: number,
        toAmount: number,
        description: string
    ) => {
        const date = dayOf(month, day);
        if (date) {
            transfers.push({ from, to, fromAmount, toAmount, description, date: formatDbDate(date) });
        }
    };

    const addTrade = (
        account: DemoAccountKey,
        investment: DemoInvestmentKey,
        month: number,
        day: number,
        isBuy: boolean,
        quantity: number,
        fees: number,
        description: string
    ) => {
        const date = dayOf(month, day);
        if (date) {
            trades.push({
                account,
                investment,
                isBuy,
                quantity,
                unitValue: unitValueOn(investment, date),
                fees,
                description,
                date: formatDbDate(date),
            });
        }
    };

    const groceries = ['Weekly groceries', 'Superindo', 'Fresh market', 'Ranch Market'];
    const dining = ['Ramen lunch', 'Team lunch', 'Coffee & pastries', 'Family dinner', 'Sushi night', 'Padang lunch', 'Martabak'];
    const streetFood = ['Street food', 'Bakso', 'Iced coffee', 'Nasi goreng', 'Gorengan', 'Es teh'];

    for (let month = 0; month < DEMO_MONTHS; month += 1) {
        // ---- BCA Platinum (IDR): salary, bills, everyday spending
        addTransaction('bca', month, 25, 'Salary', true, idr(28_500_000), 'Monthly salary');
        addTransaction('bca', month, 28, 'Interest', true, between(35_000, 48_000, 100), 'Savings interest');
        addTransaction('bca', month, 5, 'Utilities', false, between(620_000, 890_000, 1_000), 'PLN electricity');
        addTransaction('bca', month, 7, 'Utilities', false, idr(385_000), 'Home internet');
        addTransaction('bca', month, 9, 'Utilities', false, between(110_000, 160_000, 500), 'Water bill');
        addTransaction('bca', month, 11, 'Lesson', false, idr(450_000), 'Language class');
        addTransaction('bca', month, 2, 'Transport', false, between(280_000, 420_000, 1_000), 'Fuel');
        addTransaction('bca', month, 16, 'Transport', false, idr(200_000), 'E-toll top-up');
        [3, 10, 17, 24].forEach((day, index) => {
            addTransaction('bca', month, day, 'Groceries', false, between(420_000, 1_150_000, 500), groceries[(month + index) % groceries.length]);
        });
        [6, 13, 20, 27].forEach((day, index) => {
            addTransaction('bca', month, day, 'Dining', false, between(85_000, 520_000, 500), dining[(month * 4 + index) % dining.length]);
        });

        // Cash for the wallet, first of the month.
        addTransfer('bca', 'wallet', month, 1, idr(600_000), idr(600_000), 'ATM withdrawal');

        // ---- Wallet (IDR cash): small daily stuff
        [4, 8, 12, 19, 23, 26].forEach((day, index) => {
            addTransaction('wallet', month, day, 'Dining', false, between(15_000, 75_000, 500), streetFood[(month + index) % streetFood.length]);
        });
        [6, 14, 21].forEach((day) => {
            addTransaction('wallet', month, day, 'Transport', false, between(15_000, 38_000, 500), 'Ojek');
        });
        addTransaction('wallet', month, 9, 'Other', false, idr(10_000), 'Parking');
        addTransaction('wallet', month, 22, 'Other', false, idr(10_000), 'Parking');

        // ---- American Express Black (USD): subscriptions and cashback
        addTransaction('amex', month, 3, 'Software', false, usd(9.99), 'Cloud storage');
        addTransaction('amex', month, 12, 'Software', false, usd(11.99), 'Music streaming');
        addTransaction('amex', month, 18, 'Software', false, usd(6), 'VPS hosting');
        addTransaction('amex', month, 27, 'Cashback', true, between(600, 1_800, 1), 'Card cashback');

        // ---- Gold: monthly top-up from BCA
        const goldGrams = [150, 200, 100, 250, 150, 200, 150, 250, 100, 300, 200, 150][month];
        addTrade('bca', 'gold', month, 26, true, goldGrams, 0, 'Gold savings top-up');
    }

    // ---- One-offs, spread over the year
    addTransaction('bca', 1, 15, 'Clothes', false, idr(749_000), 'Running shoes');
    addTransaction('bca', 2, 8, 'Hobby', false, idr(1_150_000), 'Model kit');
    addTransaction('bca', 3, 21, 'Health', false, idr(236_500), 'Pharmacy');
    addTransaction('bca', 4, 23, 'Item Sale', true, idr(2_750_000), 'Sold old monitor');
    addTransaction('bca', 5, 11, 'Electronics', false, idr(3_899_000), 'Noise-cancelling headphones');
    addTransaction('bca', 5, 25, 'Bonus', true, idr(15_000_000), 'Performance bonus');
    addTransaction('bca', 6, 19, 'Home', false, idr(2_350_000), 'Desk chair');
    addTransaction('bca', 7, 13, 'Clothes', false, idr(1_250_000), 'Rain jacket');
    addTransaction('bca', 8, 18, 'Gift', false, idr(650_000), 'Birthday gift');
    addTransaction('bca', 9, 14, 'Tax', false, idr(1_875_000), 'Vehicle tax');
    addTransaction('bca', 10, 6, 'Hobby', false, idr(420_000), 'Light novels');
    addTransaction('bca', 11, 25, 'Bonus', true, idr(28_500_000), 'Year-end bonus');
    [1, 3, 5, 7, 9, 11].forEach((month) => {
        addTransaction('wallet', month, 17, 'Personal Care', false, idr(85_000), 'Haircut');
    });
    addTransaction('amex', 2, 15, 'Dining', false, usd(64.8), 'Dinner in Singapore');
    addTransaction('amex', 6, 2, 'Electronics', false, usd(349), 'Mechanical keyboard');
    addTransaction('amex', 9, 15, 'Dining', false, usd(52.4), 'Hotel breakfast');

    // ---- Cross-currency top-ups, IDR -> USD
    addTransfer('bca', 'amex', 1, 20, idr(16_180_000), usd(1_000), 'Top up USD');
    addTransfer('bca', 'amex', 4, 20, idr(16_450_000), usd(1_000), 'Top up USD');
    addTransfer('bca', 'amex', 7, 20, idr(16_580_000), usd(1_000), 'Top up USD');
    addTransfer('bca', 'amex', 10, 2, idr(16_720_000), usd(1_000), 'Top up USD');

    // ---- Bitcoin via BCA (quantities at 8 decimals)
    addTrade('bca', 'btc', 1, 12, true, 1_200_000, idr(25_000), 'Bought BTC');
    addTrade('bca', 'btc', 4, 18, true, 850_000, idr(25_000), 'Bought the dip');
    addTrade('bca', 'btc', 7, 9, true, 500_000, idr(25_000), 'Bought BTC');
    addTrade('bca', 'btc', 9, 22, false, 600_000, idr(25_000), 'Took some profit');
    addTrade('bca', 'btc', 10, 15, true, 400_000, idr(25_000), 'Bought BTC');

    // ---- US stocks via Amex Black
    addTrade('amex', 'amd', 0, 20, true, 5, usd(1), 'Bought AMD');
    addTrade('amex', 'nvda', 2, 8, true, 3, usd(1), 'Bought NVDA');
    addTrade('amex', 'amd', 3, 11, true, 4, usd(1), 'Bought AMD');
    addTrade('amex', 'nvda', 6, 14, true, 2, usd(1), 'Bought NVDA');
    addTrade('amex', 'amd', 8, 4, false, 3, usd(1), 'Trimmed AMD');
    addTrade('amex', 'nvda', 9, 8, true, 2, usd(1), 'Bought NVDA');
    addTrade('amex', 'amd', 10, 11, true, 2, usd(1), 'Bought AMD');

    // ---- Price updates: every anchor date after the investment's first
    // entry, skipping days that already have a trade (the trade carries the
    // price). Never before the first entry: a price on an empty holding just
    // draws a zero line at the head of the chart.
    const prices: DemoPricePlan[] = [];
    for (const investment of investments) {
        const tradeDates = new Set(trades.filter((trade) => trade.investment === investment.key).map((trade) => trade.date));
        const firstEntry = investment.openingQuantity > 0
            ? startDate
            : [...tradeDates].sort()[0];
        if (!firstEntry) {
            continue;
        }
        for (const anchorDate of anchorDates) {
            const date = formatDbDate(anchorDate);
            if (date > firstEntry && !tradeDates.has(date)) {
                prices.push({ investment: investment.key, unitValue: unitValueOn(investment.key, anchorDate), date });
            }
        }
    }

    return { startDate, accounts, investments, transactions, transfers, trades, prices };
};
