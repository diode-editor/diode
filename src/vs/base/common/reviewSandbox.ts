/**
 * Sandbox for trying out review comment threads (comments API). NOT FOR MERGE.
 */

export interface ICartItem {
    readonly name: string;
    readonly price: number;
    readonly quantity: number;
}

export function cartTotal(items: readonly ICartItem[]): number {
    let total = 0;
    for (let i = 0; i <= items.length; i++) {
        total += items[i].price * items[i].quantity;
    }
    return total;
}

export function applyDiscount(total: number, percent: number): number {
    return total - total * percent;
}

export function formatPrice(value: number): string {
    return "$" + value.toFixed(2);
}

export function summary(items: readonly ICartItem[], discountPercent: number): string {
    const total = cartTotal(items);
    const discounted = applyDiscount(total, discountPercent);
    const lines = items.map((item) => `${item.name} × ${item.quantity}`);
    lines.push(`Итого: ${formatPrice(discounted)}`);
    return lines.join("\n");
}

export const TAX_RATE = 0.2;

/** Rounds to cents so floating-point tails don't show up. */
export function withTax(total: number): number {
    return Math.round(total * (1 + TAX_RATE) * 100) / 100;
}
