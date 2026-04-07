import Elysia from "elysia";
import AuthenticationMiddleware from "@/presentation/api/middlewares/authentication.middleware";
import { ApplicationDependenciesContainer } from "@/infraestructure/dependencies/dependencies_container";
import { CreateBudgetItemApplication } from "@/application/budget_items/create_budget_item.application";
import { BudgetItemAlreadyPaidError, BudgetItemDoesNotBelongToVoucherError, BudgetItemMultipleCurrenciesProvidedError, VoucherNotFoundError } from "@/domain/errors/voucher.error";
import { UpdateBudgetItemApplication } from "@/application/budget_items/update_budget_item.application";
import { DeleteBudgetItemApplication } from "@/application/budget_items/delete_budget_item.application";
import AuthorizationMiddleware from "@/presentation/api/middlewares/authorization.middleware";
import { USER_ROLES } from "@/domain/constants/user_roles.enum";
import { GetBudgetPdfReportApplication } from "@/application/budget_items/get_budget_pdf_report.application";
import { GenerateBudgetExcelReportApplication } from "@/application/budget_items/generate_budget_excel_report.application";
import { PayBudgetItemApplication } from "@/application/budget_items/pay_budget_item.application";
import { createBudgetItemValidatorSchema } from "@/presentation/api/validators/budget_items/create_budget_item.validator";
import { updateBudgetItemValidatorSchema } from "@/presentation/api/validators/budget_items/update_budget_item.validator";

export const BudgetItemController = new Elysia({ name: "BudgetItem.Controller" })
    .use(AuthenticationMiddleware.authenticateSessionMiddleware)
    .group("/vouchers/:voucherId/budget-items", application => {
        application.guard({}, subrouter => {
            subrouter.use(AuthorizationMiddleware.authorizeActionMiddleware(
                new Set([
                    USER_ROLES.ADMIN,
                    USER_ROLES.BUDGET_ITEM_MANAGER,
                    USER_ROLES.BUDGET_ITEM_EDITOR
                ])
            ));
            subrouter.put("/:budgetItemId", async ({ params, body, session: { userId }, status }) => {
                const { budgetItemId, voucherId } = params;
                const { error, data, success } = updateBudgetItemValidatorSchema.safeParse(body);
                if (!success) {
                    return status(400, { error: { message: "The budget item payload is invalid", error: error.issues } });
                }
                const updateBudgetItemApplication = ApplicationDependenciesContainer.getApplicationDependenciesContainer().getApplicationDependency("updateBudgetItemApplication") as UpdateBudgetItemApplication;
                try {
                    const budgetItem = await updateBudgetItemApplication.updateBudgetItem(
                        voucherId,
                        budgetItemId,
                        data,
                        userId
                    );
                    return status(200, { budgetItem });
                } catch (error) {
                    if (error instanceof BudgetItemAlreadyPaidError) {
                        return status(409, { error: { message: "the budget item is paid and cannot be updated" } });
                    }
                    if (error instanceof BudgetItemMultipleCurrenciesProvidedError) {
                        return status(400, { error: { message: "a budget item cannot have both PEN and USD amounts", code: "BUDGET_ITEM_MULTIPLE_CURRENCIES_PROVIDED" } });
                    }
                    if (error instanceof VoucherNotFoundError) {
                        return status(404, { error: { message: "the voucher could not be found", code: "VOUCHER_NOT_FOUND" } });
                    }
                    if (error instanceof BudgetItemDoesNotBelongToVoucherError) {
                        return status(404, { error: { message: "the budget item does not belong to the voucher", code: "BUDGET_ITEM_DOES_NOT_BELONG_TO_VOUCHER" } });
                    }
                    throw error;
                }
            }, {
                parse: "json"
            });
            return subrouter;
        });
        application.guard({}, subrouter => {
            subrouter.use(AuthorizationMiddleware.authorizeActionMiddleware(
                new Set([
                    USER_ROLES.ADMIN,
                    USER_ROLES.TRANSACTION_MANAGER,
                ])
            ));
            subrouter.put("/:budgetItemId/pay", async ({ params, status, session: { userId } }) => {
                const { budgetItemId, voucherId } = params;
                const payBudgetItemApplication = ApplicationDependenciesContainer.getApplicationDependenciesContainer().getApplicationDependency("payBudgetItemApplication") as PayBudgetItemApplication;
                try {
                    const budgetItem = await payBudgetItemApplication.payBudgetItem(voucherId, budgetItemId, userId);
                    return status(200, { budgetItem });
                } catch (error) {
                    if (error instanceof BudgetItemAlreadyPaidError) {
                        return status(409, { error: { message: "the budget item is already paid", code: "BUDGET_ITEM_ALREADY_PAID" } });
                    }
                    if (error instanceof VoucherNotFoundError) {
                        return status(404, { error: { message: "the voucher could not be found", code: "VOUCHER_NOT_FOUND" } });
                    }
                    if (error instanceof BudgetItemDoesNotBelongToVoucherError) {
                        return status(404, { error: { message: "the budget item does not belong to the voucher", code: "BUDGET_ITEM_DOES_NOT_BELONG_TO_VOUCHER" } });
                    }
                    throw error;
                }
            }, {
                parse: "json"
            });
            return subrouter;
        });
        application.guard({}, subrouter => {
            subrouter.use(AuthorizationMiddleware.authorizeActionMiddleware(
                new Set([
                    USER_ROLES.ADMIN,
                    USER_ROLES.BUDGET_ITEM_MANAGER,
                    USER_ROLES.BUDGET_ITEM_REPORT_VIEWER
                ])
            ));
            subrouter.get("/pdf-report", async ({ set, status, params }) => {
                const { voucherId } = params;
                const getBudgetPdfReportApplication = ApplicationDependenciesContainer.getApplicationDependenciesContainer().getApplicationDependency("getBudgetPdfReportApplication") as GetBudgetPdfReportApplication;
                const { pdfFile, filename } = await getBudgetPdfReportApplication.getPdf(voucherId);
                set.headers["content-disposition"] = `filename=${filename}`;
                return status(200, pdfFile);
            });
            subrouter.get("/excel-report", async ({ set, status, params }) => {
                const { voucherId } = params;
                const generateBudgetExcelReportApplication = ApplicationDependenciesContainer.getApplicationDependenciesContainer().getApplicationDependency("generateBudgetExcelReportApplication") as GenerateBudgetExcelReportApplication;
                const excelFile = await generateBudgetExcelReportApplication.generate(voucherId);
                set.headers["content-type"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
                set.headers["content-disposition"] = `attachment; filename=${voucherId}.xlsx`;
                return status(200, excelFile);
            });
            return subrouter;
        });
        application.guard({}, subrouter => {
            subrouter.use(AuthorizationMiddleware.authorizeActionMiddleware(
                new Set([
                    USER_ROLES.ADMIN,
                    USER_ROLES.BUDGET_ITEM_MANAGER,
                ])
            ));
            subrouter.post("/", async ({ params, body, session: { userId }, status }) => {
                const { voucherId } = params;
                const { error, data, success } = createBudgetItemValidatorSchema.safeParse(body);
                if (!success) {
                    return status(400, { error: { message: "The budget item payload is invalid", error: error.issues } });
                }
                const createBudgetItemApplication = ApplicationDependenciesContainer.getApplicationDependenciesContainer().getApplicationDependency("createBudgetItemApplication") as CreateBudgetItemApplication;
                try {
                    const budgetItem = await createBudgetItemApplication.createBudgetItem(
                        voucherId,
                        data,
                        userId
                    );
                    return status(201, { budgetItem });
                } catch (error) {
                    if (error instanceof BudgetItemMultipleCurrenciesProvidedError) {
                        return status(400, { error: { message: "a budget item cannot have both PEN and USD amounts", code: "BUDGET_ITEM_MULTIPLE_CURRENCIES_PROVIDED" } });
                    }
                    if (error instanceof VoucherNotFoundError) {
                        return status(404, { error: { message: "the voucher could not be found", code: "VOUCHER_NOT_FOUND" } });
                    }
                    throw error;
                }
            }, {
                parse: "json"
            });
            subrouter.delete("/:budgetItemId", async ({ params, session: { userId }, status }) => {
                const { budgetItemId, voucherId } = params;
                const deleteBudgetItemApplication = ApplicationDependenciesContainer.getApplicationDependenciesContainer().getApplicationDependency("deleteBudgetItemApplication") as DeleteBudgetItemApplication;
                try {
                    const budgetItem = await deleteBudgetItemApplication.deleteBudgetItem(voucherId, budgetItemId, userId);
                    return status(200, { budgetItem });
                } catch (error) {
                    if (error instanceof BudgetItemAlreadyPaidError) {
                        return status(409, { error: { message: "the budget item is already paid and cannot be deleted", code: "BUDGET_ITEM_ALREADY_PAID" } });
                    }
                    if (error instanceof VoucherNotFoundError) {
                        return status(404, { error: { message: "the voucher could not be found", code: "VOUCHER_NOT_FOUND" } });
                    }
                    if (error instanceof BudgetItemDoesNotBelongToVoucherError) {
                        return status(404, { error: { message: "the budget item does not belong to the voucher", code: "BUDGET_ITEM_DOES_NOT_BELONG_TO_VOUCHER" } });
                    }
                    throw error;
                }
            });
            return subrouter;
        });
        return application;
    });