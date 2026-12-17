import { createContext } from "react";

import type { RoomParticipantSeed } from "@/pages/guild_member/WarRoomContinuation";

/** Only the retained, exact-enemy coordination workspace can offer a room handoff. */
export const CounterResultContext = createContext<{
    enemyId: number;
    openRoom: (participants: RoomParticipantSeed) => void;
} | null>(null);
