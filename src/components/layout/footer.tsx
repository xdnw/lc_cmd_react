const footerGroups = [
    {
        label: process.env.APPLICATION || "Locutus",
        links: [
            { href: process.env.REPOSITORY_URL!, label: "Source Code" },
            { href: process.env.WIKI_URL!, label: "Wiki" },
            { href: "https://locutus.link:8443/job/locutus/", label: "Jenkins" },
        ],
    },
    {
        label: "Support",
        links: [
            { href: `${process.env.REPOSITORY_URL}/issues`, label: "Issue Tracker" },
            { href: `https://discord.gg/${process.env.DISCORD_INVITE}`, label: "Discord Server" },
            { href: `discord://discord.com/users/${process.env.ADMIN_ID}`, label: "Discord User" },
            { href: `https://politicsandwar.com/nation/id=${process.env.ADMIN_NATION}`, label: "In-Game" },
            { href: `mailto:${process.env.EMAIL}`, label: "Email" },
        ],
    },
    {
        label: "Legal",
        links: [
            { href: "https://github.com/xdnw/locutus/blob/master/LICENSE", label: "License" },
            { href: "https://github.com/xdnw/locutus/blob/master/ToS.MD", label: "Terms Of Service" },
            { href: "https://github.com/xdnw/locutus/blob/master/PRIVACY.MD", label: "Privacy Policy" },
            { href: "https://github.com/xdnw/locutus/blob/master/SECURITY.md", label: "Vulnerability Disclosure" },
        ],
    },
];

export default function Footer() {
    return (
        <footer className="mt-2 border-t border-border/70 bg-background px-3 py-2.5 lg:px-4">
            <nav aria-label="Support and legal" className="mx-auto grid max-w-[90rem] gap-x-6 gap-y-2 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.25fr)_minmax(0,1fr)]">
                {footerGroups.map(group => (
                    <div key={group.label} className="min-w-0">
                        <h2 className="text-xs font-semibold text-foreground/80">{group.label}</h2>
                        <ul className="flex flex-wrap items-center gap-x-3">
                            {group.links.map(link => (
                                <li key={link.label}>
                                    <a href={link.href} className="inline-flex min-h-7 items-center rounded-sm text-sm text-muted-foreground! no-underline! hover:text-foreground! hover:underline! focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-10">
                                        {link.label}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </nav>
        </footer>
    );
}
