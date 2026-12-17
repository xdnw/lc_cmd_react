import type { LucideProps } from "lucide-react";
import type { ComponentType } from "react";

type LazyIconImporter = () => Promise<{ default: ComponentType<LucideProps> }>;

export const LAZY_ICON_IMPORTERS = {
	Activity: () => import("lucide-react/dist/esm/icons/activity.js"),
	ArrowRightToLine: () => import("lucide-react/dist/esm/icons/arrow-right-to-line.js"),
	Check: () => import("lucide-react/dist/esm/icons/check.js"),
	CheckIcon: () => import("lucide-react/dist/esm/icons/check.js"),
	ChevronDown: () => import("lucide-react/dist/esm/icons/chevron-down.js"),
	ChevronLeft: () => import("lucide-react/dist/esm/icons/chevron-left.js"),
	ChevronRight: () => import("lucide-react/dist/esm/icons/chevron-right.js"),
	ChevronUp: () => import("lucide-react/dist/esm/icons/chevron-up.js"),
	Circle: () => import("lucide-react/dist/esm/icons/circle.js"),
	CircleHelp: () => import("lucide-react/dist/esm/icons/circle-question-mark.js"),
	CircleUserRound: () => import("lucide-react/dist/esm/icons/circle-user-round.js"),
	ClipboardCheck: () => import("lucide-react/dist/esm/icons/clipboard-check.js"),
	ClipboardIcon: () => import("lucide-react/dist/esm/icons/clipboard.js"),
	Dot: () => import("lucide-react/dist/esm/icons/dot.js"),
	Download: () => import("lucide-react/dist/esm/icons/download.js"),
	ExternalLink: () => import("lucide-react/dist/esm/icons/external-link.js"),
	EyeOff: () => import("lucide-react/dist/esm/icons/eye-off.js"),
	GitPullRequest: () => import("lucide-react/dist/esm/icons/git-pull-request.js"),
	Github: () => import("lucide-react/dist/esm/icons/github.js"),
	House: () => import("lucide-react/dist/esm/icons/house.js"),
	Infinity: () => import("lucide-react/dist/esm/icons/infinity.js"),
	Joystick: () => import("lucide-react/dist/esm/icons/joystick.js"),
	KeyRound: () => import("lucide-react/dist/esm/icons/key-round.js"),
	ListChecks: () => import("lucide-react/dist/esm/icons/list-checks.js"),
	ListX: () => import("lucide-react/dist/esm/icons/list-x.js"),
	LogOut: () => import("lucide-react/dist/esm/icons/log-out.js"),
	Mail: () => import("lucide-react/dist/esm/icons/mail.js"),
	MessageCircle: () => import("lucide-react/dist/esm/icons/message-circle.js"),
	MessageSquareText: () => import("lucide-react/dist/esm/icons/message-square-text.js"),
	Moon: () => import("lucide-react/dist/esm/icons/moon.js"),
	MoreHorizontal: () => import("lucide-react/dist/esm/icons/more-horizontal.js"),
	Pause: () => import("lucide-react/dist/esm/icons/pause.js"),
	Plane: () => import("lucide-react/dist/esm/icons/plane.js"),
	Play: () => import("lucide-react/dist/esm/icons/play.js"),
	Plus: () => import("lucide-react/dist/esm/icons/plus.js"),
	RotateCcw: () => import("lucide-react/dist/esm/icons/rotate-ccw.js"),
	Sailboat: () => import("lucide-react/dist/esm/icons/sailboat.js"),
	Search: () => import("lucide-react/dist/esm/icons/search.js"),
	Settings: () => import("lucide-react/dist/esm/icons/settings.js"),
	Sheet: () => import("lucide-react/dist/esm/icons/sheet.js"),
	Shield: () => import("lucide-react/dist/esm/icons/shield.js"),
	Sun: () => import("lucide-react/dist/esm/icons/sun.js"),
	TriangleAlert: () => import("lucide-react/dist/esm/icons/triangle-alert.js"),
	User: () => import("lucide-react/dist/esm/icons/user.js"),
	Users: () => import("lucide-react/dist/esm/icons/users.js"),
	X: () => import("lucide-react/dist/esm/icons/x.js"),
	BookOpenText: () => import("lucide-react/dist/esm/icons/book-open-text.js"),
	Bug: () => import("lucide-react/dist/esm/icons/bug.js"),
	Copy: () => import("lucide-react/dist/esm/icons/copy.js"),
	AtSign: () => import("lucide-react/dist/esm/icons/at-sign.js"),
} as const satisfies Record<string, LazyIconImporter>;

export type LazyIconName = keyof typeof LAZY_ICON_IMPORTERS;
export type NormalizedLazyIconName = Lowercase<LazyIconName>;

export function normalizeLazyIconName(name: string): NormalizedLazyIconName {
	return name.toLowerCase() as NormalizedLazyIconName;
}

export const LAZY_ICON_NAMES = Object.freeze(
	Object.keys(LAZY_ICON_IMPORTERS).map((name) => normalizeLazyIconName(name)),
);