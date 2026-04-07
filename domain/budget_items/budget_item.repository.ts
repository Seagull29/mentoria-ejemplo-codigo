import { DAILY_CASH_FLOW_REVIEW_STATUS } from "../constants/daily_cash_flow_review_status.enum";
import { CreateBudgetItemInput, UpdateBudgetItemInput } from "./budget_item.command.types";
import {
    CreateBudgetItemResult,
    DeleteBudgetItemResult,
    PayBudgetItemResult,
    UpdateBudgetItemResult,
    UpdateBudgetItemReviewStatusResult
} from "./budget_item.repository.command.types";
import {
    FindBudgetItemByIdResult,
} from "./budget_item.repository.query.types";

export interface BudgetItemRepository {

    createBudgetItem(
        voucherId: string,
        budgetItem: CreateBudgetItemInput,
        // voucherFinancialData: Pick<Voucher, "totalExpenses" | "profit" | "profitMargin">,
        createdBy: string
    ): Promise<CreateBudgetItemResult | null>;

    deleteBudgetItem(
        voucherId: string,
        budgetItemId: string,
        // voucherFinancialData: Pick<Voucher, "totalExpenses" | "profit" | "profitMargin">,
        deletedBy: string
    ): Promise<DeleteBudgetItemResult | null>;

    updateBudgetItem(
        voucherId: string,
        budgetItemId: string,
        budgetItem: UpdateBudgetItemInput,
        // voucherFinancialData: Pick<Voucher, "totalExpenses" | "profit" | "profitMargin">,
        updatedBy: string
    ): Promise<UpdateBudgetItemResult | null>;

    payBudgetItem(
        voucherId: string,
        budgetItemId: string,
        reviewedBy: string
    ): Promise<PayBudgetItemResult | null>;

    updateBudgetItemReviewStatus(
        budgetItemId: string,
        reviewStatus: DAILY_CASH_FLOW_REVIEW_STATUS,
        reviewedBy: string
    ): Promise<UpdateBudgetItemReviewStatusResult | null>;

    findBudgetItemById(budgetItemId: string): Promise<FindBudgetItemByIdResult | null>;
}

