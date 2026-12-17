import { TypeBreakdown } from "@/utils/Command";

// P&W bank deposits cannot transfer credits. Keep the shared enum intact for
// ledger adjustments and other resource-map commands.
export function bankResourceMapBreakdown(original: TypeBreakdown): TypeBreakdown {
    const key = original.child?.[0];
    if (original.element !== "Map" || key?.element !== "ResourceType") return original;
    const bankKey = new TypeBreakdown(key.map, key.element, key.annotations, key.child);
    const options = key.getOptionData().withMulti(false);
    const indices = (options.options ?? []).flatMap((option, index) => option === "CREDITS" ? [] : [index]);
    options.options = indices.map(index => options.options![index]);
    if (options.subtext) options.subtext = indices.map(index => options.subtext![index]);
    bankKey.optionData = options;
    return new TypeBreakdown(original.map, original.element, original.annotations, [bankKey, ...original.child!.slice(1)]);
}

const depositLabels: Partial<Record<string, string>> = {
    amount: "Amount per nation",
    rawsDays: "Consumption days",
    raws_days_by_resource: "Consumption days by resource",
    keepWarchestFactor: "Warchest multiplier",
    keepPerCity: "Reserve per city",
    keepTotal: "Total reserve",
    unitResources: "Reserve for unit purchases",
    mailResults: "Send in-game mail",
    dm: "Send Discord DM",
    useApi: "Deposit via API",
    customMessage: "Message",
};
const depositDelivery = new Set(["mailResults", "dm", "useApi", "customMessage"]);

// Locutus currently groups message flags under the API heading. They are
// independent delivery choices; present their actual meaning together.
export function bankDepositArgumentPresentation(name: string) {
    return { label: depositLabels[name], delivery: depositDelivery.has(name) };
}
