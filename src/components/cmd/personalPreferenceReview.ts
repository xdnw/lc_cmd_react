// Real command consequences. The same review applies in the generic runner
// and the personal preferences entry, including omitted default arguments.
export function personalPreferenceReview(command: string, values: Record<string, string | string[]>) {
    switch (command.toLowerCase()) {
        case "role optout":
            return String(values.optOut ?? "").toLowerCase() === "false"
                ? { confirm: "Resume logging", message: "Allow future war room relays and interview logging across Discord servers. Deleted interview messages cannot be restored." }
                : { confirm: "Opt out and delete records", message: "Stop war room relays and interview logging and delete your stored interview messages across all Discord servers using Locutus. Deleted records cannot be restored." };
        case "alerts beige beigealertoptout":
            return { confirm: "Change beige opt-out", message: "Toggle the server’s beige opt-out role. If no role is configured, this instead disables automatic beige alerts and clears your saved beige reminders." };
        case "alerts beige beigealertmode":
            return String(values.mode ?? "").toUpperCase() === "NO_ALERTS"
                ? { confirm: "Disable and clear reminders", message: "No alerts clears all your saved beige reminders." }
                : { confirm: "Change alert mode", message: "Enabling automatic beige alerts can remove your beige opt-out role in other Discord servers." };
        default:
            return undefined;
    }
}
