// Loads the demo data from demoDataPlan.ts — for README screenshots and
// poking at the UI, never for a real install. Only reachable from App Settings
// when running in Expo Go (see isDemoSeedEnabled).
//
// Everything goes through the app's normal write paths (insertInvestment,
// insertBulkImport, insertInvestmentAdjustment), so balances and holdings are
// produced by the same replay a user's data gets, and the same validation
// (future dates, negative balances, currency mismatches) applies. The one
// exception is the accounts: insertAccount anchors the balance at TODAY, which
// would make six months of history "explain" the opening balance instead of
// building on it, so they are inserted directly, anchored at the start date.
//
// Refuses to run unless the database has no accounts, investments or
// transactions, so it can never mix into real data. If a later step fails
// after accounts were written, it wipes what it wrote — safe only because of
// that emptiness check.
import Constants, { ExecutionEnvironment } from 'expo-constants';

import { getDBConnection, InsertOrUpdateResult, runInTransaction } from '@/database/dbService';
import { insertInvestmentAdjustment } from '@/database/tables/investmentHistories';
import { insertInvestment } from '@/database/tables/investments';
import {
    BulkInvestmentInput,
    BulkTransactionInput,
    BulkTransferInput,
    insertBulkImport,
} from '@/database/tables/transactions';
import { describeError } from '@/utils/userFacingError';

import { buildDemoPlan, DemoAccountKey, DemoInvestmentKey } from './demoDataPlan';

// Expo Go only: no dev build, preview or release APK ever runs as StoreClient.
// Deliberately not keyed on hasNativePbkdf2() (utils/pbkdf2.ts), even though
// that is also false in Expo Go: it is false in an APK whose native crypto
// module failed to load too, which would put this button in a release build.
export const isDemoSeedEnabled = (): boolean =>
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

const notEmptyMessage =
    'Demo data can only be loaded into an empty database. Clear the app data (or reinstall) first.';

const wipeSeededRows = async (): Promise<void> => {
    await runInTransaction<void>(async (tx) => {
        // Child tables first: foreign keys are on.
        await tx.execAsync('DELETE FROM TransferTransactionGroups;');
        await tx.execAsync('DELETE FROM InvestmentHistories;');
        await tx.execAsync('DELETE FROM Transactions;');
        await tx.execAsync('DELETE FROM Investments;');
        await tx.execAsync('DELETE FROM Accounts;');
        return { commit: true, result: undefined };
    });
};

export const seedDemoData = async (now: Date = new Date()): Promise<InsertOrUpdateResult> => {
    let wroteRows = false;

    const fail = async (message: string, detail?: string): Promise<InsertOrUpdateResult> => {
        if (wroteRows) {
            try {
                await wipeSeededRows();
            } catch (wipeError) {
                console.error('Failed to remove partial demo data:', wipeError);
                return {
                    Status: 'Error',
                    Message: `${message} Some demo rows could not be removed; clear the app data before trying again.`,
                    Detail: detail,
                };
            }
        }
        return { Status: 'Error', Message: message, Detail: detail };
    };

    try {
        const db = await getDBConnection();
        const plan = buildDemoPlan(now);

        // ---- 1. Only into an empty database
        const counts = await db.getFirstAsync<{ Accounts: number; Investments: number; Transactions: number }>(
            `SELECT
                (SELECT COUNT(*) FROM Accounts) AS Accounts,
                (SELECT COUNT(*) FROM Investments) AS Investments,
                (SELECT COUNT(*) FROM Transactions) AS Transactions`
        );
        if (!counts || counts.Accounts > 0 || counts.Investments > 0 || counts.Transactions > 0) {
            return { Status: 'Error', Message: notEmptyMessage };
        }

        // ---- 2. Resolve names to ids. Categories are matched by name because
        // the starter rows are ordinary, editable rows; a renamed one falls
        // back to that type's "Other", and the row is dropped if that is gone
        // too.
        const currencyRows = await db.getAllAsync<{ Id: number; Code: string }>(
            "SELECT Id, Code FROM Currencies WHERE Code IN ('IDR', 'USD')"
        );
        const currencyIds = new Map(currencyRows.map((row) => [row.Code, row.Id]));
        if (!currencyIds.has('IDR') || !currencyIds.has('USD')) {
            return { Status: 'Error', Message: 'The IDR and USD currencies are needed for the demo data.' };
        }

        const categoryRows = await db.getAllAsync<{ Id: number; Name: string; IsIncome: number }>(
            `SELECT c.Id, c.Name, tt.IsIncome
             FROM Categories c
             INNER JOIN TransactionTypes tt ON tt.Id = c.TransactionTypeId
             WHERE c.IsActive = 1 AND c.Id > 4`
        );
        const categoryKey = (name: string, isIncome: boolean) => `${isIncome ? 1 : 0}:${name.toLowerCase()}`;
        const categoryIds = new Map(categoryRows.map((row) => [categoryKey(row.Name, Boolean(row.IsIncome)), row.Id]));
        const findCategoryId = (name: string, isIncome: boolean): number | undefined =>
            categoryIds.get(categoryKey(name, isIncome)) ?? categoryIds.get(categoryKey('Other', isIncome));

        const investmentCategoryRows = await db.getAllAsync<{ Id: number; Name: string }>(
            'SELECT Id, Name FROM InvestmentCategories WHERE IsActive = 1'
        );
        const investmentCategoryIds = new Map(investmentCategoryRows.map((row) => [row.Name.toLowerCase(), row.Id]));

        // ---- 3. Accounts, anchored at the start date
        const accountIds = await runInTransaction<Map<DemoAccountKey, number>>(async (tx) => {
            const ids = new Map<DemoAccountKey, number>();
            for (const account of plan.accounts) {
                const result = await tx.runAsync(
                    `INSERT INTO Accounts (
                        Name,
                        Balance,
                        OpeningBalance,
                        OpeningBalanceDate,
                        BalanceAnchorDate,
                        CurrencyId,
                        CreatedAt
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [
                        account.name,
                        account.openingBalance,
                        account.openingBalance,
                        plan.startDate,
                        plan.startDate,
                        currencyIds.get(account.currencyCode)!,
                        plan.startDate,
                    ]
                );
                ids.set(account.key, result.lastInsertRowId);
            }
            return { commit: true, result: ids };
        });
        wroteRows = true;
        const accountId = (key: DemoAccountKey) => accountIds.get(key)!;

        // ---- 4. Investments
        const investmentIds = new Map<DemoInvestmentKey, number>();
        for (const investment of plan.investments) {
            const result = await insertInvestment(
                investment.name,
                currencyIds.get(investment.currencyCode)!,
                investment.openingQuantity,
                investment.openingUnitValue,
                plan.startDate,
                investmentCategoryIds.get(investment.categoryName.toLowerCase()) ?? null,
                investment.unit,
                investment.quantityDecimals
            );
            if (result.Status !== 'Success' || result.DataId === undefined) {
                return fail(`Could not create ${investment.name}: ${result.Message ?? 'unknown error'}`, result.Detail);
            }
            investmentIds.set(investment.key, result.DataId);
        }

        // ---- 5. Transactions, transfers and trades in one bulk import: one
        // transaction, one replay per account and investment at the end.
        const transactions: BulkTransactionInput[] = [];
        for (const row of plan.transactions) {
            const categoryId = findCategoryId(row.categoryName, row.isIncome);
            if (categoryId === undefined) {
                continue;
            }
            transactions.push({
                Description: row.description,
                CategoryId: categoryId,
                Amount: row.amount,
                AccountId: accountId(row.account),
                TransactionDate: row.date,
            });
        }
        const transfers: BulkTransferInput[] = plan.transfers.map((row) => ({
            Description: row.description,
            FromAccountId: accountId(row.from),
            ToAccountId: accountId(row.to),
            FromAmount: row.fromAmount,
            ToAmount: row.toAmount,
            TransactionDate: row.date,
        }));
        const trades: BulkInvestmentInput[] = plan.trades.map((row) => ({
            Description: row.description,
            AccountId: accountId(row.account),
            InvestmentId: investmentIds.get(row.investment)!,
            IsBuy: row.isBuy,
            Quantity: row.quantity,
            UnitValue: row.unitValue,
            AdditionalFees: row.fees,
            TransactionDate: row.date,
        }));

        const bulkResult = await insertBulkImport(transactions, transfers, trades);
        if (bulkResult.Status !== 'Success') {
            return fail(`Could not write the demo transactions: ${bulkResult.Message ?? 'unknown error'}`, bulkResult.Detail);
        }

        // ---- 6. Price updates (adjustments with no quantity change)
        for (const price of plan.prices) {
            const result = await insertInvestmentAdjustment(investmentIds.get(price.investment)!, {
                date: price.date,
                quantityDelta: 0,
                unitValue: price.unitValue,
                note: null,
            });
            if (result.Status !== 'Success') {
                return fail(`Could not write a demo price update: ${result.Message ?? 'unknown error'}`, result.Detail);
            }
        }

        return {
            Status: 'Success',
            Message: `Added ${plan.accounts.length} accounts, ${plan.investments.length} investments and ${
                transactions.length + transfers.length + trades.length
            } transactions from ${plan.startDate}. Restart the app so every screen reloads.`,
        };
    } catch (error) {
        const described = describeError(error, 'Failed to load the demo data.');
        return fail(described.Message, described.Detail);
    }
};
