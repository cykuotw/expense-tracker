import { FormEvent, useEffect, useRef } from "react";
import { Navigate } from "react-router-dom";
import { useReturnNavigation } from "../../hooks/navigation";
import { toast } from "react-hot-toast";
import { mdiCheck } from "@mdi/js";
import Icon from "@mdi/react";

import { ExpenseAllocation } from "../../types/allocation";
import { GroupMember } from "../../types/group";
import MobilePageHeader from "../MobilePageHeader";
import DesktopBackLink from "../DesktopBackLink";
import { Button } from "../ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "../ui/card";
import ExpenseAllocationModeSelector from "./ExpenseAllocationModeSelector";
import ExpenseParticipantAllocationTable from "./ExpenseParticipantAllocationTable";
import { useExpenseSplitDraft } from "./useExpenseSplitDraft";

const DIRECT_ROUTE_TOAST_ID = "expense-split-direct-route-recovery";

interface SplitExpensePageProps {
    allocation: ExpenseAllocation;
    amountDigits: number | null;
    currency: string;
    groupMembers: GroupMember[];
    mainFormVisited: boolean;
    onSave: (allocation: ExpenseAllocation) => void;
    returnTo: string;
    allowZero?: boolean;
    pendingReceiptAdjustments?: boolean;
    total: string;
}

export default function SplitExpensePage({
    allocation,
    amountDigits,
    currency,
    groupMembers,
    mainFormVisited,
    onSave,
    returnTo,
    total,
    allowZero,
    pendingReceiptAdjustments = false,
}: SplitExpensePageProps) {
    const { finish } = useReturnNavigation(returnTo);
    const errorSummaryRef = useRef<HTMLDivElement>(null);
    const {
        calculation,
        draftAllocation,
        entries,
        failedSaveCount,
        markInvalidSave,
        mode,
        setMode,
        touchedFields,
        touchField,
        updateEntry,
    } = useExpenseSplitDraft({
        allocation,
        amountDigits,
        currency,
        members: groupMembers,
        allowZero,
        total,
    });

    useEffect(() => {
        if (!mainFormVisited) {
            toast.error("Open the expense form before configuring its split.", {
                id: DIRECT_ROUTE_TOAST_ID,
            });
        }
    }, [mainFormVisited]);

    useEffect(() => {
        if (failedSaveCount > 0 && !calculation.valid) {
            errorSummaryRef.current?.focus();
        }
    }, [calculation.valid, failedSaveCount]);

    if (!mainFormVisited) {
        return <Navigate replace to={returnTo} />;
    }

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        if (!calculation.valid) {
            markInvalidSave();
            return;
        }
        onSave(draftAllocation);
        finish();
    };

    return (
        <div className="page-shell expense-form-page">
            <div className="page-container max-w-5xl">
                <MobilePageHeader
                    title="Split expense"
                    backTo={returnTo}
                    backLabel="Cancel split changes"
                />
                <DesktopBackLink to={returnTo} label="Cancel split changes" />

                <div className="page-header desktop-page-header expense-form-header">
                    <div className="page-header__copy expense-form-header__copy">
                        <div className="page-eyebrow">Expense</div>
                        <h1 className="page-title">Split expense</h1>
                        <p className="page-copy">
                            Choose who owes this {total || "0"} {currency}{" "}
                            expense.
                        </p>
                    </div>
                </div>

                <form
                    className="flex flex-col gap-5 pb-28 md:pb-8"
                    noValidate
                    onSubmit={handleSubmit}
                >
                    {pendingReceiptAdjustments ? (
                        <p className="text-sm text-muted-foreground" role="status">
                            This split uses the current total. Apply your receipt adjustments on the expense page to update it.
                        </p>
                    ) : null}
                    <div
                        data-slot="split-editor"
                        className="overflow-hidden rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 md:contents"
                    >
                        <Card className="rounded-b-none bg-transparent pb-0 ring-0 md:rounded-xl md:bg-card md:pb-(--card-spacing) md:ring-1">
                            <CardHeader>
                                <CardTitle>How should it be split?</CardTitle>
                                <CardDescription>
                                    Your selection controls the fields shown
                                    below.
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="min-w-0">
                                <ExpenseAllocationModeSelector
                                    mode={mode}
                                    onModeChange={setMode}
                                />
                            </CardContent>
                        </Card>

                        <ExpenseParticipantAllocationTable
                            amountDigits={amountDigits}
                            calculation={calculation}
                            currency={currency}
                            entries={entries}
                            errorSummaryRef={errorSummaryRef}
                            members={groupMembers}
                            mode={mode}
                            onTouchField={touchField}
                            onUpdateEntry={updateEntry}
                            touchedFields={touchedFields}
                        />
                    </div>

                    <div className="expense-split-actions">
                        <Button
                            className="min-h-12 w-full md:w-auto md:min-w-36"
                            type="submit"
                        >
                            <Icon
                                path={mdiCheck}
                                data-icon="inline-start"
                                aria-hidden="true"
                            />
                            Save split
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
}
