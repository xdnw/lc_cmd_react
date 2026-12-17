import { describe, expect, it } from "vitest";

import { CM } from "@/utils/Command";
import { browseCommands, commandBrowseTopic, commandBrowseTopics, searchCommands } from "./commandSearch";

const commands = CM.getCommands();

function paths(query: string): string[] {
    return searchCommands(commands, query).map((command) => command.getPathString());
}

describe("ordinary command discovery using generated command metadata", () => {
    it.each([
        ["inspect a nation", "who"],
        ["look up nation", "who"],
        ["inspect an alliance", "who"],
        ["calculate infrastructure cost", "infra cost"],
        ["my nation", "me"],
        ["find raids", "war find raid"],
        ["get resources", "transfer self"],
        ["attack odds", "simulate casualties"],
        ["best city build", "city optimalbuild"],
        ["check my balance", "deposits check"],
        ["market price", "trade price"],
        ["can i raid", "war dnr"],
        ["alliance roster", "alliance listalliancemembers"],
        ["request funding", "grant request create"],
        ["member audit", "audit run"],
        ["raid finder", "war find raid"],
        ["war targets", "war find enemy"],
        ["damage targets", "war find damage"],
        ["look up a war", "war card"],
        ["city cost calculator", "city cost"],
        ["infrastructure cost calculator", "infra cost"],
        ["land cost calculator", "land cost"],
        ["project purchase cost", "project cost"],
        ["research upgrade cost", "research cost"],
        ["city improvement cost", "building cost"],
        ["member taxes paid", "tax records"],
        ["tax deposit credits", "tax deposits"],
        ["required tax rates", "tax listbracketauto"],
        ["spy finder", "spy find target"],
        ["spy purchase audit", "audit hasnotboughtspies"],
        ["missed spy buys", "audit hasnotboughtspies"],
        ["beige reminder", "alerts beige beigealert"],
    ])("ranks %s as a useful existing action", (query, firstPath) => {
        expect(paths(query)[0]).toBe(firstPath);
    });

    it.each(["/who", "/war find raid", "/grant city", "/transfer resources"])(
        "puts exact literal %s ahead of descriptions and aliases",
        (query) => {
            expect(paths(query)[0]).toBe(query.slice(1));
        },
    );

    it("ranks ordinary nation information ahead of administrative debugging", () => {
        const found = paths("inspect a nation");
        expect(found.indexOf("nation who")).toBeGreaterThan(0);
        expect(found.indexOf("nation who")).toBeLessThan(found.indexOf("admin debug nation_meta"));
    });

    it("finds grant-request operations before incidental server configuration on a plural query", () => {
        const found = paths("grant requests");
        expect(found[0]).toMatch(/^grant request /);
        expect(found.indexOf("grant request create")).toBeLessThan(found.indexOf("settings_bank_grants grant_request_decay"));
    });

    it("indexes both argument descriptions and literal camel-case identifiers", () => {
        expect(paths("listRawUserIds")).toContain("who");
        expect(paths("paginated info")).toContain("who");
    });

    it("keeps every generated command while surfacing different ordinary activities before maintenance", () => {
        const ordered = browseCommands(commands);
        expect(new Set(ordered)).toEqual(new Set(commands));
        expect(ordered).toHaveLength(commands.length);
        const firstScreen = ordered.slice(0, 7).map(commandBrowseTopic);
        expect(ordered.slice(0, 7).map(command => command.getPathString())).toEqual([
            "me", "war find raid", "city cost", "trade price", "deposits check", "audit run", "alliance stats ranking",
        ]);
        expect(new Set(firstScreen)).toEqual(new Set(commandBrowseTopics.slice(0, -1).map(topic => topic.id)));
        expect(ordered.findIndex(command => command.getPathString() === "war find raid"))
            .toBeLessThan(ordered.findIndex(command => command.getPathString() === "admin bot stop"));
        expect(ordered.findIndex(command => command.getPathString() === "deposits check"))
            .toBeLessThan(ordered.findIndex(command => command.getPathString() === "admin bot stop"));
        expect(paths("/admin bot stop")[0]).toBe("admin bot stop");
        expect(ordered.findIndex(command => command.getPathString() === "audit run"))
            .toBeLessThan(ordered.findIndex(command => command.getPathString() === "audit hasnotboughtspies"));
    });

    it("partitions real families without omitting uncommon commands or adding commands to a subset", () => {
        const partition = commandBrowseTopics.flatMap(topic => browseCommands(commands, topic.id));
        expect(partition).toHaveLength(commands.length);
        expect(new Set(partition)).toEqual(new Set(commands));
        const war = browseCommands(commands, "war");
        expect(war.map(command => command.getPathString())).toContain("war sheet blitzsheet");
        expect(searchCommands(war, "attack odds")[0]?.getPathString()).toBe("simulate casualties");
        expect(browseCommands(war, "bank")).toEqual([]);
    });

    it("groups reminders, subscriptions and equivalent treaty paths by the activity", () => {
        const topicOf = (path: string) => commandBrowseTopic(commands.find(command => command.getPathString() === path)!);
        expect(topicOf("alerts beige beigealert")).toBe("war");
        expect(topicOf("alerts login")).toBe("war");
        expect(topicOf("alerts bank subscribe")).toBe("bank");
        expect(topicOf("alerts trade price")).toBe("trade");
        expect(topicOf("alerts audit optout")).toBe("staff");
        expect(topicOf("alliance treaty list")).toBe("staff");
        expect(topicOf("treaty list")).toBe("staff");
        expect(searchCommands(browseCommands(commands, "war"), "beige reminder")[0]?.getPathString())
            .toBe("alerts beige beigealert");
    });

    it("groups upgrade calculators, city builds, military and economic facts by actual activity", () => {
        const topicOf = (path: string) => commandBrowseTopic(commands.find(command => command.getPathString() === path)!);
        for (const path of ["city cost", "infra cost", "land cost", "project cost", "research cost", "building cost", "unit cost", "city optimalbuild", "city revenue", "infra roi", "build get"]) {
            expect(topicOf(path), path).toBe("costs");
        }
        expect(topicOf("unit buy_sheet")).toBe("war");
        expect(topicOf("unit history")).toBe("war");
        expect(topicOf("color revenue")).toBe("trade");
        expect(topicOf("continent radiation")).toBe("stats");
        expect(topicOf("research sheet")).toBe("stats");
        expect(topicOf("project sheet")).toBe("stats");
        expect(topicOf("project costsheet")).toBe("costs");
        expect(topicOf("research sync")).toBe("server");
        expect(topicOf("research view_nation")).toBe("nation");
    });

    it("finds a spy purchase audit within the supplied contextual subset", () => {
        const subset = commands.filter(command => ["who", "audit hasnotboughtspies"].includes(command.getPathString()));
        expect(searchCommands(subset, "spy purchase audit").map(command => command.getPathString()))
            .toEqual(["audit hasnotboughtspies"]);
    });

    it("leaves full command browsing and the supplied subset intact", () => {
        expect(searchCommands(commands, " ")).toBe(commands);
        const readOnly = commands.filter((command) => command.getPathString() === "me");
        expect(searchCommands(readOnly, "inspect a nation").every((command) => readOnly.includes(command))).toBe(true);
        expect(paths("unrelatedqwerty")).toEqual([]);
    });
});
