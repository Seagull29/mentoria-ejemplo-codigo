import { BudgetItemEntity } from "@/domain/budget_items/budget_item.entity";
import { BudgetItemRepository } from "@/domain/budget_items/budget_item.repository";
import { CURRENCY_ISO_4217 } from "@/domain/constants/currency_iso_4217.enum";
import { VoucherNotFoundError } from "@/domain/errors/voucher.error";
import { EventBusAdapter } from "@/domain/messaging/event_bus.port";
import { MoneyValueObject } from "@/domain/value_objects/money.value_object";
import { VoucherAggregate } from "@/domain/vouchers/voucher.aggregate";
import { VoucherRepository } from "@/domain/vouchers/voucher.repository";
import { CONSOLE_LOGGER } from "@/infraestructure/logging/logtape_logging.adapter";
import { CreateBudgetItemApplicationDTO } from "./dtos/create_budget_item.application.dto";

export class CreateBudgetItemApplication {

    readonly #voucherRepository: VoucherRepository;
    readonly #budgetItemRepository: BudgetItemRepository;
    readonly #eventBusAdapter: EventBusAdapter;

    public constructor(voucherRepository: VoucherRepository, budgetItemRepository: BudgetItemRepository, eventBusAdapter: EventBusAdapter) {
        this.#voucherRepository = voucherRepository;
        this.#budgetItemRepository = budgetItemRepository;
        this.#eventBusAdapter = eventBusAdapter;
    }

    public async createBudgetItem(voucherId: string, budgetItemData: CreateBudgetItemApplicationDTO, createdBy: string) {
        const voucher = await this.#voucherRepository.getVoucherSummary(voucherId);
        if (voucher === null) {
            CONSOLE_LOGGER.warn(`From application: There was an error while fetching voucher with id ${voucherId}`);
            throw new Error(`From application: There was an error while fetching voucher with id ${voucherId}`);
        }
        if (!voucher) {
            CONSOLE_LOGGER.warn(`From application: Voucher with id ${voucherId} does not exist`);
            throw new VoucherNotFoundError(`From application: Voucher with id ${voucherId} does not exist`);
        }
        const budgetItemEntity = new BudgetItemEntity(budgetItemData.amountUsd, budgetItemData.amountPen, new MoneyValueObject(0, voucher.currencyIso4217 as CURRENCY_ISO_4217));
        const voucherAggregate = new VoucherAggregate({
            id: voucher.id,
            totalExpenses: voucher.totalExpenses,
            projectedProfit: voucher.projectedProfit,
            currencyIso4217: voucher.currencyIso4217,
            finalPrice: voucher.finalPrice
        });
        const updatedVoucherFinancialData = voucherAggregate.addBudgetItem(budgetItemEntity, {
            rate: budgetItemData.exchangeRatePenUsd,
            date: new Date()
        });
        const newBudgetItem = await this.#budgetItemRepository.createBudgetItem(voucherId, {
            ...budgetItemData,
            totalAmountVoucherCurrency: updatedVoucherFinancialData.totalAmountVoucherCurrency,
            voucherCurrencyIso4217: voucher.currencyIso4217 as CURRENCY_ISO_4217,
        },
            // updatedVoucherFinancialData.voucherFinancialData, 
            createdBy
        );
        if (!newBudgetItem) {
            CONSOLE_LOGGER.warn(`From application: There was an error while creating budget item for voucher with id ${voucherId}`);
            throw new Error(`From application: There was an error while creating budget item for voucher with id ${voucherId}`);
        }
        voucherAggregate.dispatchBudgetItemCreationEvent();
        this.#eventBusAdapter.publishAll(voucherAggregate.pullDomainEvents());
        return newBudgetItem;

    }

}