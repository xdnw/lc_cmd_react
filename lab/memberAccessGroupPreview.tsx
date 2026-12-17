import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider } from "@/components/api/SessionContext";
import { DialogProvider } from "@/components/layout/DialogContext";
import { ThemeProvider } from "@/components/ui/theme-provider";
import { SelectedMemberAccessButton } from "@/components/cmd/SelectedMemberAccess";
import { MemberAccessButton } from "@/components/cmd/MemberAccess";
import "@/index.css";

if (import.meta.env.MODE !== "lab") throw new Error("Member access preview requires the isolated lab.");

const checked = [
    { id: 92001, name: "Alder Reach" },
    { id: 92002, name: "Northglass" },
    { id: 92101, name: "Fern Crossing" },
];

createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={new QueryClient()}>
        <SessionProvider>
            <ThemeProvider defaultTheme="dark" storageKey="vite-ui-theme">
                <DialogProvider>
                    <main className="min-h-screen bg-background text-foreground p-4">
                        <h1 className="text-base font-semibold mb-2">Selected member access · lab</h1>
                        <div className="flex flex-wrap gap-2">
                            <SelectedMemberAccessButton nations={checked} />
                            <MemberAccessButton nation={checked[0]} />
                        </div>
                    </main>
                </DialogProvider>
            </ThemeProvider>
        </SessionProvider>
    </QueryClientProvider>,
);
