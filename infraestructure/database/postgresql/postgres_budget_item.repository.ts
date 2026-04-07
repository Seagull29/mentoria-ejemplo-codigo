import { BudgetItemRepository } from "@/domain/budget_items/budget_item.repository";
import {
    CreateBudgetItemResult,
    DeleteBudgetItemResult,
    PayBudgetItemResult,
    UpdateBudgetItemResult,
} from "@/domain/budget_items/budget_item.repository.command.types";
import {
    FindBudgetItemByIdResult,
} from "@/domain/budget_items/budget_item.repository.query.types";
import { CreateBudgetItemInput, UpdateBudgetItemInput } from "@/domain/budget_items/budget_item.command.types";
import { BUDGET_ITEM_STATUS } from "@/domain/constants/budget_item_status.enum";
import { DAILY_CASH_FLOW_REVIEW_STATUS } from "@/domain/constants/daily_cash_flow_review_status.enum";
import { VoucherAggregate } from "@/domain/vouchers/voucher.aggregate";
import { CONSOLE_LOGGER } from "@/infraestructure/logging/logtape_logging.adapter";
import { SQL } from "bun";
import util from "util";

export class PostgresBudgetItemRepository implements BudgetItemRepository {

    readonly #postgresPool: SQL;

    public constructor(postgresPool: SQL) {
        this.#postgresPool = postgresPool;
    }

    public async createBudgetItem(voucherId: string, budgetItem: CreateBudgetItemInput, createdBy: string): Promise<CreateBudgetItemResult | null> {
        try {
            const result = await this.#postgresPool.begin(async tx => {
                await tx`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`;
                await tx.unsafe(util.format("SET LOCAL transaction.user_id = %s", createdBy));
                // Lock the voucher
                const currentVoucher = await tx`SELECT * FROM vouchers WHERE id = ${voucherId} FOR UPDATE`;
                const newBudgetItem = await tx`
                    INSERT INTO voucher_budget_items (voucher_id, service_date, location_id, description, supplier, amount_usd, amount_pen, total_amount_voucher_currency, exchange_rate_pen_usd, payment_date, payment_method, voucher_currency_iso_4217, status, invoice_number, details, category, created_by)
                    VALUES (${voucherId}, ${budgetItem.serviceDate}, ${budgetItem.locationId}, ${budgetItem.description}, ${budgetItem.supplier}, ${budgetItem.amountUsd}, ${budgetItem.amountPen}, ${budgetItem.totalAmountVoucherCurrency}, ${budgetItem.exchangeRatePenUsd}, ${budgetItem.paymentDate}, ${budgetItem.paymentMethod}, ${budgetItem.voucherCurrencyIso4217}, ${budgetItem.status}, ${budgetItem.invoiceNumber}, ${budgetItem.details}, ${budgetItem.category}, ${createdBy})
                    RETURNING id
                `;
                const budgetItemId = newBudgetItem[0].id;
                const voucher = currentVoucher[0];
                const updatedTotalExpenses = Number(voucher.total_expenses) + budgetItem.totalAmountVoucherCurrency;
                const actualExpensesPaid = Number(voucher.actual_expenses_paid) + (budgetItem.status === BUDGET_ITEM_STATUS.PENDING ? 0 : budgetItem.totalAmountVoucherCurrency);
                const pendingExpenses = Number(voucher.pending_expenses) + (budgetItem.status === BUDGET_ITEM_STATUS.PENDING ? budgetItem.totalAmountVoucherCurrency : 0);
                const projectedProfit = VoucherAggregate.calculateProfit(
                    Number(voucher.final_price),
                    updatedTotalExpenses
                );
                const projectedProfitMargin = VoucherAggregate.calculateProfitMargin(
                    projectedProfit,
                    Number(voucher.final_price)
                );
                const realizedProfit = VoucherAggregate.calculateProfit(
                    Number(voucher.actual_revenue_received),
                    actualExpensesPaid
                );
                const realizedProfitMargin = VoucherAggregate.calculateProfitMargin(
                    realizedProfit,
                    Number(voucher.actual_revenue_received)
                );
                await tx`
                    UPDATE vouchers SET 
                        total_expenses = ${updatedTotalExpenses}, 
                        projected_profit = ${projectedProfit}, 
                        projected_profit_margin = ${projectedProfitMargin}, 
                        actual_expenses_paid = ${actualExpensesPaid},
                        pending_expenses = ${pendingExpenses},
                        realized_profit = ${realizedProfit}, 
                        realized_profit_margin = ${realizedProfitMargin},
                        last_profit_calculation_at = ${new Date()},
                        last_profit_calculation_by = ${createdBy}
                    WHERE id = ${voucherId}
                `;
                return budgetItemId;
            });
            return result;
        } catch (error) {
            CONSOLE_LOGGER.error(`From infraestructure: Error creating budget item: ${error}`);
            return null;
        }
    }

    public async deleteBudgetItem(voucherId: string, budgetItemId: string, deletedBy: string): Promise<DeleteBudgetItemResult | null> {
        try {
            const result = await this.#postgresPool.begin(async tx => {
                await tx`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`;
                await tx.unsafe(util.format("SET LOCAL transaction.user_id = %s", deletedBy));
                // Lock the voucher
                const currentVoucher = await tx`SELECT * FROM vouchers WHERE id = ${voucherId} FOR UPDATE`;
                const currentBudgetItem = await tx`SELECT * FROM voucher_budget_items WHERE id = ${budgetItemId} FOR UPDATE`;
                const deletedBudgetItem = await tx`
                    DELETE FROM voucher_budget_items WHERE id = ${budgetItemId} 
                    RETURNING id, voucher_id as "voucherId"
                `;
                const deletedBudgetItemId = deletedBudgetItem[0]?.id;
                const voucher = currentVoucher[0];
                const oldBudgetItem = currentBudgetItem[0];
                const updatedTotalExpenses = Number(voucher.total_expenses) - Number(oldBudgetItem?.total_amount_voucher_currency);
                const updatedActualExpensesPaid = Number(voucher.actual_expenses_paid) - (oldBudgetItem?.status === BUDGET_ITEM_STATUS.PENDING ? 0 : Number(oldBudgetItem?.total_amount_voucher_currency));
                const updatedPendingExpenses = Number(voucher.pending_expenses) - (oldBudgetItem?.status === BUDGET_ITEM_STATUS.PENDING ? Number(oldBudgetItem?.total_amount_voucher_currency) : 0);
                const projectedProfit = VoucherAggregate.calculateProfit(
                    Number(voucher.final_price),
                    updatedTotalExpenses
                );
                const projectedProfitMargin = VoucherAggregate.calculateProfitMargin(
                    projectedProfit,
                    Number(voucher.final_price)
                );
                const realizedProfit = VoucherAggregate.calculateProfit(
                    Number(voucher.actual_revenue_received),
                    updatedActualExpensesPaid
                );
                const realizedProfitMargin = VoucherAggregate.calculateProfitMargin(
                    realizedProfit,
                    Number(voucher.actual_revenue_received)
                );
                await tx`
                    UPDATE vouchers SET 
                        total_expenses = ${updatedTotalExpenses}, 
                        projected_profit = ${projectedProfit},
                        projected_profit_margin = ${projectedProfitMargin},
                        actual_expenses_paid = ${updatedActualExpensesPaid},
                        pending_expenses = ${updatedPendingExpenses},
                        realized_profit = ${realizedProfit},
                        realized_profit_margin = ${realizedProfitMargin},
                        last_profit_calculation_at = ${new Date()},
                        last_profit_calculation_by = ${deletedBy}
                    WHERE id = ${voucherId}
                `;
                return deletedBudgetItemId;
            });
            return result;
        } catch (error) {
            CONSOLE_LOGGER.error(`From infraestructure: Error deleting budget item with ID ${budgetItemId}: ${error}`);
            return null;
        }
    }

    public async updateBudgetItem(voucherId: string, budgetItemId: string, budgetItem: UpdateBudgetItemInput, updatedBy: string): Promise<UpdateBudgetItemResult | null> {
        try {
            const result = await this.#postgresPool.begin(async tx => {
                await tx`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`;
                await tx.unsafe(util.format("SET LOCAL transaction.user_id = %s", updatedBy));
                // Lock the voucher 
                const currentVoucher = await tx`SELECT * FROM vouchers WHERE id = ${voucherId} FOR UPDATE`;
                const currentBudgetItem = await tx`SELECT * FROM voucher_budget_items WHERE id = ${budgetItemId} FOR UPDATE`;
                const now = new Date();
                const updatedBudgetItem = await tx`
                    UPDATE voucher_budget_items SET service_date = ${budgetItem.serviceDate}, location_id = ${budgetItem.locationId}, description = ${budgetItem.description}, supplier = ${budgetItem.supplier}, amount_usd = ${budgetItem.amountUsd}, amount_pen = ${budgetItem.amountPen}, total_amount_voucher_currency = ${budgetItem.totalAmountVoucherCurrency}, exchange_rate_pen_usd = ${budgetItem.exchangeRatePenUsd}, payment_date = ${budgetItem.paymentDate}, payment_method = ${budgetItem.paymentMethod}, voucher_currency_iso_4217 = ${budgetItem.voucherCurrencyIso4217}, status = ${budgetItem.status}, invoice_number = ${budgetItem.invoiceNumber}, last_update_at = ${now}, last_update_by = ${updatedBy}, details = ${budgetItem.details}, category = ${budgetItem.category}
                    WHERE id = ${budgetItemId}
                    RETURNING id, voucher_id as "voucherId"
                `;
                const voucher = currentVoucher[0];
                const oldBudgetItem = currentBudgetItem[0];
                const updatedTotalExpenses = Number(voucher.total_expenses) - Number(oldBudgetItem.total_amount_voucher_currency) + Number(budgetItem.totalAmountVoucherCurrency);
                // * In case of ADVANCE_PAID status where the amount was already paid
                const updatedActualExpensesPaid = Number(voucher.actual_expenses_paid) -
                    (oldBudgetItem.status === BUDGET_ITEM_STATUS.PENDING ?
                        0 : Number(oldBudgetItem.total_amount_voucher_currency)) +
                    (budgetItem.status === BUDGET_ITEM_STATUS.PENDING ?
                        0 : Number(budgetItem.totalAmountVoucherCurrency));
                // * In case of ADVANCE_PAID status where the amount was already paid
                const updatedPendingExpenses = Number(voucher.pending_expenses) -
                    (oldBudgetItem.status === BUDGET_ITEM_STATUS.PENDING ?
                        Number(oldBudgetItem.total_amount_voucher_currency) : 0) +
                    (budgetItem.status === BUDGET_ITEM_STATUS.PENDING ?
                        Number(budgetItem.totalAmountVoucherCurrency) : 0);
                const projectedProfit = VoucherAggregate.calculateProfit(
                    Number(voucher.final_price),
                    updatedTotalExpenses
                );
                const projectedProfitMargin = VoucherAggregate.calculateProfitMargin(
                    projectedProfit,
                    Number(voucher.final_price)
                );
                const realizedProfit = VoucherAggregate.calculateProfit(
                    Number(voucher.actual_revenue_received),
                    updatedActualExpensesPaid
                );
                const realizedProfitMargin = VoucherAggregate.calculateProfitMargin(
                    realizedProfit,
                    Number(voucher.actual_revenue_received)
                );
                await tx`
                    UPDATE vouchers SET 
                        total_expenses = ${updatedTotalExpenses}, 
                        projected_profit = ${projectedProfit}, 
                        projected_profit_margin = ${projectedProfitMargin},
                        pending_expenses = ${updatedPendingExpenses},
                        actual_expenses_paid = ${updatedActualExpensesPaid},
                        realized_profit = ${realizedProfit},
                        realized_profit_margin = ${realizedProfitMargin},
                        last_profit_calculation_at = ${now},
                        last_profit_calculation_by = ${updatedBy}
                    WHERE id = ${voucherId}
                `;
                return updatedBudgetItem[0]?.id;
            });
            return result;
        } catch (error) {
            CONSOLE_LOGGER.error(`From infraestructure: Error updating budget item with ID ${budgetItemId}: ${error}`);
            return null;
        }
    }

    public async payBudgetItem(voucherId: string, budgetItemId: string, paidBy: string): Promise<PayBudgetItemResult | null> {
        try {
            const result = await this.#postgresPool.begin(async tx => {
                await tx`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`;
                await tx.unsafe(util.format("SET LOCAL transaction.user_id = %s", paidBy));
                // Lock the voucher 
                const currentVoucher = await tx`SELECT * FROM vouchers WHERE id = ${voucherId} FOR UPDATE`;
                const currentBudgetItem = await tx`SELECT * FROM voucher_budget_items WHERE id = ${budgetItemId} FOR UPDATE`;
                const voucher = currentVoucher[0];
                const oldBudgetItem = currentBudgetItem[0];
                const now = new Date();
                const paidBudgetItem = await tx`
                    UPDATE voucher_budget_items SET 
                        status = ${BUDGET_ITEM_STATUS.PAID},
                        review_status = ${DAILY_CASH_FLOW_REVIEW_STATUS.PENDING},
                        paid_at = ${now},
                        paid_by = ${paidBy},
                        last_update_at = ${now},
                        last_update_by = ${paidBy}
                    WHERE id = ${budgetItemId}
                    RETURNING id
                `;
                const updatedActualExpensesPaid = Number(voucher.actual_expenses_paid) + Number(oldBudgetItem.total_amount_voucher_currency);
                const updatedPendingExpenses = Number(voucher.pending_expenses) - Number(oldBudgetItem.total_amount_voucher_currency);
                const realizedProfit = VoucherAggregate.calculateProfit(
                    Number(voucher.actual_revenue_received),
                    updatedActualExpensesPaid
                );
                const realizedProfitMargin = VoucherAggregate.calculateProfitMargin(
                    realizedProfit,
                    Number(voucher.actual_revenue_received)
                );
                await tx`
                    UPDATE vouchers SET 
                        actual_expenses_paid = ${updatedActualExpensesPaid},
                        pending_expenses = ${updatedPendingExpenses},
                        realized_profit = ${realizedProfit},
                        realized_profit_margin = ${realizedProfitMargin},
                        last_profit_calculation_at = ${now},
                        last_profit_calculation_by = ${paidBy}
                    WHERE id = ${voucherId}
                `;
                return paidBudgetItem[0]?.id;
            });
            return result;
        } catch (error) {
            CONSOLE_LOGGER.error(`From infraestructure: Error paying budget item with ID ${budgetItemId}`, { error });
            return null;
        }
    }

    public async findBudgetItemById(budgetItemId: string): Promise<FindBudgetItemByIdResult | null> {
        try {
            const budgetItem = await this.#postgresPool`
                SELECT id, voucher_id as "voucherId", service_date as "serviceDate", location_id as "locationId", description, supplier, amount_usd as "amountUsd", amount_pen as "amountPen", total_amount_voucher_currency as "totalAmountVoucherCurrency", exchange_rate_pen_usd as "exchangeRatePenUsd", payment_date as "paymentDate", payment_method as "paymentMethod", voucher_currency_iso_4217 as "voucherCurrencyIso4217", status, review_status AS "reviewStatus", invoice_number as "invoiceNumber", category
                FROM voucher_budget_items 
                WHERE id = ${budgetItemId} 
            ` as FindBudgetItemByIdResult[];
            return budgetItem[0] || null
        } catch (error) {
            CONSOLE_LOGGER.error(`From infraestructure: Error finding budget item with ID ${budgetItemId}: ${error}`)
            return null;
        }
    }
}
