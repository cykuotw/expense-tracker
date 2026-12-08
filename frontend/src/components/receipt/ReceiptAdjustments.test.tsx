import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { reviseReceiptAdjustments } from "@/lib/receiptDraft";
import type { ReceiptAdjustments } from "@/types/ocr";
import { InlineReceiptAdjustments } from "./ReceiptAdjustments";

function CreateAmounts({ initial, total: initialTotal }: { initial: ReceiptAdjustments; total: string }) {
    const [adjustments, setAdjustments] = useState(initial);
    const result = reviseReceiptAdjustments(initialTotal, "", {}, adjustments, 2);
    const pending = Object.values(adjustments).some(value => value !== undefined) && result === null;

    return (
        <>
            <output aria-label="Total paid">{result?.total ?? "—"}</output>
            <InlineReceiptAdjustments adjustments={adjustments} amount={initialTotal} total={result?.total ?? ""}
                subtotal="" currency="CAD" digits={2} pending={pending} usesAdjustmentBase onChange={setAdjustments} />
            <button type="button" disabled={pending}>Save expense</button>
        </>
    );
}

afterEach(cleanup);

it("updates total paid inline and withholds it while the redemption is invalid", () => {
    render(<CreateAmounts initial={{ loyaltyRedemption: "10.00" }} total="30.00" />);
    const redemption = screen.getByLabelText("Loyalty redemption");
    const total = screen.getByLabelText("Total paid");
    const save = screen.getByRole("button", { name: "Save expense" });

    fireEvent.change(redemption, { target: { value: "12.00" } });
    expect(total).toHaveTextContent("18.00");
    expect(save).toBeEnabled();

    fireEvent.change(redemption, { target: { value: "31.00" } });
    expect(save).toBeDisabled();
    expect(total).toHaveTextContent("—");
    expect(screen.queryByText(/at or below the receipt total/)).not.toBeInTheDocument();
    fireEvent.blur(redemption);
    expect(redemption).toHaveAccessibleDescription(/at or below the receipt total/);

    fireEvent.change(redemption, { target: { value: "30.00" } });
    expect(total).toHaveTextContent("0.00");
    expect(save).toBeEnabled();
    expect(redemption).not.toHaveAttribute("aria-invalid");

    fireEvent.click(screen.getByRole("button", { name: "Remove redemption" }));
    expect(total).toHaveTextContent("30.00");
    expect(screen.queryByLabelText("Loyalty redemption")).not.toBeInTheDocument();
});

it("keeps unused adjustments folded and allows canceling a blank adjustment", () => {
    render(<CreateAmounts initial={{}} total="" />);
    const save = screen.getByRole("button", { name: "Save expense" });
    expect(screen.queryByLabelText("Receipt discount")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Add redemption or discount", { exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "Add receipt discount" }));
    expect(screen.getByLabelText("Receipt discount")).toHaveValue("");
    expect(screen.queryByLabelText("Where the discount was applied")).not.toBeInTheDocument();
    expect(save).toBeDisabled();

    const remove = screen.getByRole("button", { name: "Remove discount" });
    fireEvent.blur(screen.getByLabelText("Receipt discount"), { relatedTarget: remove });
    expect(screen.queryByText("Enter a valid discount greater than zero.")).not.toBeInTheDocument();
    fireEvent.click(remove);
    expect(screen.queryByLabelText("Receipt discount")).not.toBeInTheDocument();
    expect(save).toBeEnabled();
});
