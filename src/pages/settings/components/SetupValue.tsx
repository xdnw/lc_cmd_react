import { useRegistrationNames, registrationLabel } from "../allianceRegistration";
import { channelMention, useDefenseChannelChoices, type ChannelChoice } from "../defenseChannelChoices";
import { DEFENSE_CHANNEL_SETTING, type SettingRow } from "../settingsDomain";

export default function SetupValue({ row, link = false, channelDirectory }: { row: SettingRow; link?: boolean; channelDirectory?: readonly ChannelChoice[] }) {
    const defense = row.settingKey === DEFENSE_CHANNEL_SETTING || row.settingKey === "RECRUIT_MESSAGE_OUTPUT";
    const channelSetting = defense || row.flags.isChannelType;
    const { channels } = useDefenseChannelChoices(channelSetting && !channelDirectory && !row.value.unreadable);
    const names = useRegistrationNames(row.settingKey === "ALLIANCE_ID");
    if (row.value.unreadable) return <>Unavailable</>;
    if (!row.value.hasValue && !row.value.inherited) return <>Not set</>;
    const value = row.value.rawText || row.value.inherited?.rawText || row.value.displayText;
    if (!channelSetting) return <>{registrationLabel(value, names)}</>;
    const channel = (channelDirectory ?? channels).find(channel => channel.mention === channelMention(value));
    const display = channel?.name || row.value.displayText || row.value.inherited?.displayText || value;
    return <>{link && channel?.jumpUrl ? <a className="text-primary hover:underline" href={channel.jumpUrl} target="_blank" rel="noreferrer">{display}</a> : display}{defense && channel?.canBotTalk === false && <span className="text-destructive"> · Bot cannot send</span>}</>;
}
