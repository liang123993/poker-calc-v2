import { Transfer } from "@/types/player";

export interface ReceiverGroup {
    to: string;
    transfers: Transfer[];
    total: number;
}

/** Payments grouped by who receives them. Each total is exactly the sum of the amounts shown. */
export function groupByReceiver(transfers: Transfer[]): ReceiverGroup[] {
    const groups = new Map<string, Transfer[]>();
    for (const transfer of transfers) {
        groups.set(transfer.to, [...(groups.get(transfer.to) ?? []), transfer]);
    }
    return Array.from(groups, ([to, received]) => ({
        to,
        transfers: received,
        total: received.reduce((cents, transfer) => cents + Math.round(transfer.amount * 100), 0) / 100,
    }));
}
