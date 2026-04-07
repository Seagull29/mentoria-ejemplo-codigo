import { AggregateRoot } from "../shared/aggregate_root";

export class VoucherAggregate extends AggregateRoot {

    public constructor() {
        super();
    }

    // ... otros métodos

    public addBudgetItem(budgetItemEntity: BudgetItemEntity, rate: ExchangeRateSchema) {
        const { totalExpenses, finalPrice, currencyIso4217 } = this.#voucherProps;
        if (budgetItemEntity.amountPen.amount > 0 && budgetItemEntity.amountUsd.amount > 0) {
            CONSOLE_LOGGER.warn(`From domain: Both pen amount and usd amount cannot be added for a single budget item`);
            throw new BudgetItemMultipleCurrenciesProvidedError(`From domain: Both pen amount and usd amount cannot be added for a single budget item`);
        }
        const converter = CurrencyConverter.fromExchangeRate(rate);
        const convertedUsdAmount = converter.convert(budgetItemEntity.amountUsd, currencyIso4217 as CURRENCY_ISO_4217).amount;
        const convertedPenAmount = converter.convert(budgetItemEntity.amountPen, currencyIso4217 as CURRENCY_ISO_4217).amount;
        const totalBudgetItemAmount = convertedUsdAmount + convertedPenAmount;
        const updatedTotalExpenses = Number(totalExpenses) + totalBudgetItemAmount;
        const updatedProfit = VoucherAggregate.calculateProfit(Number(finalPrice), updatedTotalExpenses);
        const updatedProfitMargin = VoucherAggregate.calculateProfitMargin(updatedProfit, Number(finalPrice));
        return {
            totalAmountVoucherCurrency: totalBudgetItemAmount,
            voucherFinancialData: {
                profit: updatedProfit,
                totalExpenses: updatedTotalExpenses,
                profitMargin: updatedProfitMargin
            }
        };
    }

    public dispatchBudgetItemCreationEvent() {
        this.addDomainEvent(new BudgetItemCreatedEvent(this.#voucherProps.id!));
    }

    // otros métodos

}