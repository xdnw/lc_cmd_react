import { randomUUID } from "node:crypto";
import { assertArgs, balance, findNation, guilds, profiles, resourceTypes, scalar, type Args, type LabState } from "./fixtures";

// A synthetic Google TransferSheet already contains these recipients. It is
// deliberately different from the roster's checked Alder Reach/Northglass.
const sheetUrl = "https://docs.google.com/spreadsheets/d/LABTransferSheet123/edit#gid=0";
const unconfirmedSheetUrl = "https://docs.google.com/spreadsheets/d/LABTransferUnknown123/edit#gid=0";
const longSheetUrl = "https://docs.google.com/spreadsheets/d/LABTransferLong123/edit#gid=0";
type Row = { id: number; money: number; status?: string };
const mixedRows: Row[] = [{ id: 92001, money: 1500 }, { id: 92003, money: 50000000 }, { id: 92002, money: 750 }];
const longRows: Row[] = Array.from({ length: 18 }, (_, i) => ({
    id: 92001 + i, money: 750 + i * 125,
    status: ["SUCCESS", "ESCROWED", "SENT_TO_ALLIANCE_BANK", "INSUFFICIENT_FUNDS", "OTHER", "TURN_CHANGE", "BLOCKADE"][i % 7],
}));
type Review = { key: string; sheet: string; note: string; account: number };
const reviews = new WeakMap<LabState, Review>();
let messageId = Date.now() * 1000;
const code = (s: string) => "`" + s + "`";
const money = (value: number) => "{MONEY=" + value.toLocaleString("en-US") + "}";
const url = (id: number) => "https://politicsandwar.com/nation/id=" + id;
const name = (id: number) => findNation(String(id)).nation;
const link = (id: number) => "[" + name(id) + "](<" + url(id) + ">)";
const vector = (amount: number) => resourceTypes.map((_, i) => i === 0 ? amount : 0);
const reject = (content: string) => [{ content, success: false }];

// Mirrors the concrete shape of BankCommands.transferBulkWithErrors and
// TransferResult.toEmbedString: review embeds the Google sheet link + total;
// confirmation contains the server-issued key; successful rows get embeds,
// failure rows and the final total are in the terminal content/TSV attachment.
export function bulkTransfer(state: LabState, args: Args): object[] {
    assertArgs(args, "sheet", "bank_note", "nation_account", "force", "key");
    if (state.profile !== "officer" || state.guild !== guilds[0].id) return reject("No permission for this account");
    const sheet = scalar(args, "sheet");
    if (sheet !== sheetUrl && sheet !== longSheetUrl && sheet !== unconfirmedSheetUrl) return reject("Lab fixture: No transfer sheet found");
    const rows = sheet === longSheetUrl ? longRows : mixedRows;
    const total = rows.reduce((sum, row) => sum + row.money, 0);
    const note = scalar(args, "bank_note") ?? "DEPOSIT";
    if (!/^#?deposit$/i.test(note)) return reject("Lab fixture: expected deposit note");
    const account = scalar(args, "nation_account");
    const accountId = account ? findNation(account).id : profiles.officer.nation;
    if (accountId !== profiles.officer.nation) return reject("Lab fixture: only the officer's explicit deposit account is seeded");
    const force = scalar(args, "force") === "true";
    const key = scalar(args, "key");
    if (!force) {
        if (key) return reject("No amount has been approved for transfer. Please try again");
        const review = { key: randomUUID(), sheet, note, account: accountId };
        reviews.set(state, review);
        return [{
            id: ++messageId, timestamp: Date.now(),
            embeds: [{
                title: "Transfer ~$" + total.toLocaleString("en-US") + " to (" + rows.length + " nations)",
                description: "Total: " + code(money(total)) + "\nNote: " + code("#deposit") + "\n\ntransfers: " + sheetUrl
            }],
            buttons: [{
                label: "Confirm",
                cmd: JSON.stringify({ ...args, force: "true", key: review.key, "": "transfer bulk" }),
            }],
        }];
    }
    const approved = reviews.get(state);
    if (!key || !approved || key !== approved.key || approved.sheet !== sheet || approved.note !== note || approved.account !== accountId) {
        return reject("No amount has been approved for transfer. Please try again");
    }
    // A transport can end without a result after the reviewed mutation attempt.
    // No success or financial effect is invented for this fixture.
    if (sheet === unconfirmedSheetUrl) return [];
    // This is a local bounded fixture, not a simulated Google sheet or real
    // settlement. Debit only the seeded successful account, leaving the failed
    // attempt untouched; recorded bank counterparty details are not modeled.
    const results: object[] = [];
    const lines: string[] = [];
    const failures: string[] = [];
    const failureCounts: Record<string, number> = {};
    let sent = 0;
    for (const row of rows) {
        const affordable = balance(state, findNation(String(accountId))).total[0] >= row.money;
        const status = row.status ?? (row.id === 92002 && affordable ? "SENT_TO_ALLIANCE_BANK" : affordable ? "SUCCESS" : "INSUFFICIENT_FUNDS");
        const incomplete = status === "SENT_TO_ALLIANCE_BANK";
        const success = ["SUCCESS", "ESCROWED", "SENT_TO_ALLIANCE_BANK"].includes(status);
        const response = incomplete ? "Routed transfer incomplete; check bank transactions before retrying." :
            status === "SUCCESS" ? "You successfully transferred funds from the alliance bank." :
            status === "ESCROWED" ? "Funds escrowed for withdrawal at a later date." :
            status === "BLOCKADE" ? "Recipient is blockaded." :
            status === "TURN_CHANGE" ? "Transfer not confirmed near turn change." :
            status === "OTHER" ? "API response unavailable." : "Insufficient funds";
        lines.push([url(row.id), false, "{ " + vector(row.money).map(value => value.toFixed(1)).join(",") + " }", status, '"' + response + '"'].join("\t"));
        if (success) {
            // Do not invent a final receipt or intermediate bank record for the incomplete route.
            if (status === "SUCCESS") state.withdrawals.push({ id: 98000 + state.withdrawals.length, nation: accountId, amount: vector(row.money), time: Date.now() });
            sent += row.money;
            results.push({
                id: ++messageId, timestamp: Date.now(),
                embeds: [{
                    title: (incomplete ? "Incomplete routed transfer to nation:" : status === "ESCROWED" ? "Successfully escrowed to nation:" : "Successfully transferred to nation:") + name(row.id),
                    description: "**Status:** " + code(status) + "\n**To:** " + link(row.id) +
                        " | [Copper Coast](https://politicsandwar.com/alliance/id=91001)\n" + (incomplete ? "**Requested amount:** " : "**Amount:** ") + code(money(row.money)) +
                        "\n - worth: " + code("$" + row.money.toLocaleString("en-US")) +
                        "\n**Note:** " + code("#deposit") + "\n**Response:** " + response,
                }],
            });
        } else {
            // Preserve the current duplicate/explanatory malformed trailing
            // error line emitted by BankCommands (status joined after flag).
            failureCounts[status] = (failureCounts[status] ?? 0) + 1;
            failures.push(url(row.id) + "\tfalse" + status + "\t\"- " + response + "\"");
        }
    }
    if (sheet === longSheetUrl) {
        failures.push(url(999999) + "\tfalseINVALID_DESTINATION\t\"- Recipient failed sheet validation\"");
        failureCounts.INVALID_DESTINATION = 1;
    }
    results.push({
        id: ++messageId, timestamp: Date.now(),
        content: (failures.length ? "Summary: " + code("{" + Object.entries(failureCounts).map(([status, count]) => status + "=" + count).join(", ") + "}") + "\n" : "") +
            "Done!\nTotal sent: " + code(money(sent)) + " worth: ~$" + sent.toLocaleString("en-US"),
        files: { "transfer-results.csv": [...lines, ...failures].join("\n") + "\n" },
    });
    return results;
}
