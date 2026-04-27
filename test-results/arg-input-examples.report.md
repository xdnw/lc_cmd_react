# ArgInput Example Report

Generated at: 2026-03-08T12:00:00.000Z

## Summary

- Total examples: 260
- Supported examples: 254
- Unsupported examples: 6
- Default failures: 31
- Paste failures: 42
- Unsupported or paste-unfriendly cases: 6

## Default Failures

- AppMenu | "user" | QueryComponent [AppMenu] | Backend request failed for AppMenu: AppMenu requires a guild. Please select a guild.
- AppMenu | "message" | QueryComponent [AppMenu] | Backend request failed for AppMenu: AppMenu requires a guild. Please select a guild.
- DBAlliance | "13809" | QueryComponent [DBAlliance] | No backend match for "13809". Unmatched: 13809. Backend options (558): The Athenian Confederacy [14643], Celestial Mystery [14841], European forces [14775], HOUSE OF LORDS [11279], Orchid [9432], Respublica Romana [5012], General Area of Three Ostriches [14974], The Knights Radiant [1584], Matshaa fan club [15039], TFC [15040] ... (+548 more).
- DBAlliance | "https://politicsandwar.com/alliance/id=13809" | QueryComponent [DBAlliance] | No backend match for "https://politicsandwar.com/alliance/id=13809". Unmatched: https://politicsandwar.com/alliance/id=13809. Backend options (558): The Athenian Confederacy [14643], Celestial Mystery [14841], European forces [14775], HOUSE OF LORDS [11279], Orchid [9432], Respublica Romana [5012], General Area of Three Ostriches [14974], The Knights Radiant [1584], Matshaa fan club [15039], TFC [15040] ... (+548 more).
- DBAlliancePosition | "23212" | QueryComponent [DBAlliancePosition] | Backend request failed for DBAlliancePosition: DBAlliancePosition requires a guild. Please select a guild.
- DBAlliancePosition | "Meow" | QueryComponent [DBAlliancePosition] | Backend request failed for DBAlliancePosition: DBAlliancePosition requires a guild. Please select a guild.
- DBLoan | "1234" | QueryComponent [DBLoan] | Backend returned 0 options for DBLoan.
- DBNation | "<@664156861033086987>" | QueryComponent [DBNation] | No backend match for "<@664156861033086987>". Unmatched: <@664156861033086987>. Backend options (15114): Viltrum empire [745350], Weona [673189], Italy [761444], Hindu Swaraj [751023], Pakistan99 [752210], The Obsidian Technocracy [762631], Jordandia [572139], BlackWaterCorporation [160416], Elouan [763556], Rodoxia [763818] ... (+15104 more).
- GrantRequest | "1234" | QueryComponent [GrantRequest] | Backend request failed for GrantRequest: GrantRequest requires a guild. Please select a guild.
- Map<Research,Integer> | "{GROUND_COST=12,AIR_CAPACITY=2}" | MapInput | Expected 2 map entries, rendered 1.
- Map<ResourceType,Double> | "{money=1.2,food=6}" | MapInput | Expected 2 map entries, rendered 0.
- Member | "@xdnw" | QueryComponent [Member] | Backend request failed for Member: Member requires a guild. Please select a guild.
- Member | "borg" | QueryComponent [Member] | Backend request failed for Member: Member requires a guild. Please select a guild.
- NationOrAllianceOrGuildOrTaxid | "tax_id=26171" | CompositeQueryComponent [DBNation, DBAlliance, GuildDB, TaxBracket] | No backend match for "tax_id=26171". Unmatched: tax_id=26171. Backend options (15687): Viltrum empire [745350], Weona [673189], Italy [761444], Hindu Swaraj [751023], Pakistan99 [752210], The Obsidian Technocracy [762631], Jordandia [572139], BlackWaterCorporation [160416], Elouan [763556], Rodoxia [763818] ... (+15677 more). Warning: TaxBracket: TaxBracket requires a guild. Please select a guild.
- NationOrAllianceOrGuildOrTaxid | "https://politicsandwar.com/index.php?id=15&tax_id=26171" | CompositeQueryComponent [DBNation, DBAlliance, GuildDB, TaxBracket] | No backend match for "https://politicsandwar.com/index.php?id=15&tax_id=26171". Unmatched: https://politicsandwar.com/index.php?id=15&tax_id=26171. Backend options (15687): Viltrum empire [745350], Weona [673189], Italy [761444], Hindu Swaraj [751023], Pakistan99 [752210], The Obsidian Technocracy [762631], Jordandia [572139], BlackWaterCorporation [160416], Elouan [763556], Rodoxia [763818] ... (+15677 more). Warning: TaxBracket: TaxBracket requires a guild. Please select a guild.
- Role | "@drone" | QueryComponent [Role] | Backend request failed for Role: Role requires a guild. Please select a guild.
- Role | "drone" | QueryComponent [Role] | Backend request failed for Role: Role requires a guild. Please select a guild.
- Role | "672263980193939469" | QueryComponent [Role] | Backend request failed for Role: Role requires a guild. Please select a guild.
- Set<Category> | "interview,test,info" | QueryComponent [Category] | Backend request failed for Category: Category requires a guild. Please select a guild.
- Set<Member> | "*" | QueryComponent [Member] | Backend request failed for Member: Member requires a guild. Please select a guild.
- Set<NationOrAllianceOrGuildOrTaxid> | "borg,AA:Singularity,672217848311054346,tax_id=26171" | CompositeQueryComponent [DBNation, DBAlliance, GuildDB, TaxBracket] | No backend match for "borg,AA:Singularity,672217848311054346,tax_id=26171". Unmatched: tax_id=26171. Backend options (15687): Viltrum empire [745350], Weona [673189], Italy [761444], Hindu Swaraj [751023], Pakistan99 [752210], The Obsidian Technocracy [762631], Jordandia [572139], BlackWaterCorporation [160416], Elouan [763556], Rodoxia [763818] ... (+15677 more). Warning: TaxBracket: TaxBracket requires a guild. Please select a guild.
- Set<Role> | "@drone,@cube" | QueryComponent [Role] | Backend request failed for Role: Role requires a guild. Please select a guild.
- String[GuildCoalition] | "dnr" | QueryComponent [String[GuildCoalition]] | Backend request failed for String[GuildCoalition]: String[GuildCoalition] requires a guild. Please select a guild.
- TaxBracket | "26171" | QueryComponent [TaxBracket] | Backend request failed for TaxBracket: TaxBracket requires a guild. Please select a guild.
- TaxBracket | "tax_id=26171" | QueryComponent [TaxBracket] | Backend request failed for TaxBracket: TaxBracket requires a guild. Please select a guild.
- TaxBracket | "https://politicsandwar.com/index.php?id=15&tax_id=26171" | QueryComponent [TaxBracket] | Backend request failed for TaxBracket: TaxBracket requires a guild. Please select a guild.
- TextChannel | "#xdn" | QueryComponent [TextChannel] | Backend request failed for TextChannel: TextChannel requires a guild. Please select a guild.
- TextChannel | "672310912090243092" | QueryComponent [TextChannel] | Backend request failed for TextChannel: TextChannel requires a guild. Please select a guild.
- TextChannel | "<#672310912090243092>" | QueryComponent [TextChannel] | Backend request failed for TextChannel: TextChannel requires a guild. Please select a guild.
- Treaty | "1234:5678" | QueryComponent [Treaty] | No backend match for "1234:5678". Unmatched: 1234:5678. Backend options (558): EXTENSION:Paddys Pub/AA:14968 [33310], EXTENSION:House Targaryen I/Bad Banking Business by Boris [33376], NAP:Defensive Treaty Organization/AA:14120 [31331], MDOAP:United Socialist Nations/Paddys Pub [32716], MDOAP:Singularity/House Stark [32651], EXTENSION:House Targaryen I/Freedom Fighters of Orbis [33574], MDOAP:Federated States of Orbis/The Fremen [31200], MDP:AA:14254/The Rising Coast [31727], MDOAP:Singularity/The Fighting Pacifists [32650], OFFSHORE:Melbourne Commune/United Socialist Nations [33309] ... (+548 more).
- User | "Borg" | QueryComponent [User] | No backend match for "Borg". Unmatched: Borg. Backend options (247): cadn [228928965845188608], imgnAI [1054891522786611231], epicbeetle626 [501191012493033482], assisaki [1051851858735534141], dr.rush [217897994375266304], booboo5298 [1123729132379971656], Ticket Tool [557628352828014614], therealiodinamacer [974805584845099028], pwmernal [1338479826637557760], johan27 [236027696780541953] ... (+237 more).

## Paste Failures

- AppMenu | "user" | QueryComponent [AppMenu] | Backend request failed for AppMenu: AppMenu requires a guild. Please select a guild.
- AppMenu | "message" | QueryComponent [AppMenu] | Backend request failed for AppMenu: AppMenu requires a guild. Please select a guild.
- DBAlliance | "13809" | QueryComponent [DBAlliance] | No backend match for "13809". Unmatched: 13809. Backend options (558): The Athenian Confederacy [14643], Celestial Mystery [14841], European forces [14775], HOUSE OF LORDS [11279], Orchid [9432], Respublica Romana [5012], General Area of Three Ostriches [14974], The Knights Radiant [1584], Matshaa fan club [15039], TFC [15040] ... (+548 more).
- DBAlliance | "https://politicsandwar.com/alliance/id=13809" | QueryComponent [DBAlliance] | No backend match for "https://politicsandwar.com/alliance/id=13809". Unmatched: https://politicsandwar.com/alliance/id=13809. Backend options (558): The Athenian Confederacy [14643], Celestial Mystery [14841], European forces [14775], HOUSE OF LORDS [11279], Orchid [9432], Respublica Romana [5012], General Area of Three Ostriches [14974], The Knights Radiant [1584], Matshaa fan club [15039], TFC [15040] ... (+548 more).
- DBAlliancePosition | "23212" | QueryComponent [DBAlliancePosition] | Backend request failed for DBAlliancePosition: DBAlliancePosition requires a guild. Please select a guild.
- DBAlliancePosition | "Meow" | QueryComponent [DBAlliancePosition] | Backend request failed for DBAlliancePosition: DBAlliancePosition requires a guild. Please select a guild.
- DBLoan | "1234" | QueryComponent [DBLoan] | Backend returned 0 options for DBLoan.
- DBNation | "<@664156861033086987>" | QueryComponent [DBNation] | No backend match for "<@664156861033086987>". Unmatched: <@664156861033086987>. Backend options (15114): Viltrum empire [745350], Weona [673189], Italy [761444], Hindu Swaraj [751023], Pakistan99 [752210], The Obsidian Technocracy [762631], Jordandia [572139], BlackWaterCorporation [160416], Elouan [763556], Rodoxia [763818] ... (+15104 more).
- GrantRequest | "1234" | QueryComponent [GrantRequest] | Backend request failed for GrantRequest: GrantRequest requires a guild. Please select a guild.
- Map<CityRanges,Set<BeigeReason>> | "c1-9:*\nc10+:INACTIVE,VACATION_MODE,APPLICANT" | MapInput | Expected pasted map output {c1-9=*,c10+=INACTIVE,VACATION_MODE,APPLICANT}, got (empty).
- Map<MilitaryUnit,Long> | "{soldiers=12,tanks=56}" | MapInput | Expected pasted map output {soldiers=12,tanks=56}, got (empty).
- Map<NationFilter,MMRMatcher> | "#cities<10:505X\n#cities>=10:0250" | MapInput | Expected pasted map output {#cities<10=505X,#cities>=1002}, got (empty).
- Map<NationFilter,Role> | "#cities<10:@someRole\n#cities>=10:@otherRole" | MapInput | Expected pasted map output {#cities<10=@someRole,#cities>=10:@otherRole}, got (empty).
- Map<NationFilter,TaxBracket> | "#cities<10:1\n#cities>=10:2" | MapInput | Expected pasted map output {#cities<10=1,#cities>=10:2}, got (empty).
- Map<NationFilter,TaxRate> | "#cities<10:100/100\n#cities>=10:25/25" | MapInput | Expected pasted map output {#cities<10=100/100,#cities>=10:25/25}, got (empty).
- Map<Research,Integer> | "{GROUND_COST=12,AIR_CAPACITY=2}" | MapInput | Expected pasted map output {GROUND_COST=12,AIR_CAPACITY=2}, got (empty).
- Map<ResourceType,Double> | "{money=1.2,food=6}" | MapInput | Expected pasted map output {MONEY=1.2,FOOD=6}, got (empty).
- Map<ResourceType,Double> | "{food=1}*1.5" | MapInput | Expected pasted map output {{food=1}*1.5}, got (empty).
- Map<Role,Set<Role>> | "@drone=@cube,@la\n@cube=@la,@drone" | MapInput | Expected pasted map output {@drone=@cube,@la,@cube=@la,@drone}, got (empty).
- Map<String,String> | "foo=bar,baz=qux" | MapInput | Expected pasted map output {foo=bar,baz=qux}, got (empty).
- Member | "@xdnw" | QueryComponent [Member] | Backend request failed for Member: Member requires a guild. Please select a guild.
- Member | "borg" | QueryComponent [Member] | Backend request failed for Member: Member requires a guild. Please select a guild.
- NationOrAllianceOrGuildOrTaxid | "tax_id=26171" | CompositeQueryComponent [DBNation, DBAlliance, GuildDB, TaxBracket] | No backend match for "tax_id=26171". Unmatched: tax_id=26171. Backend options (15687): Viltrum empire [745350], Weona [673189], Italy [761444], Hindu Swaraj [751023], Pakistan99 [752210], The Obsidian Technocracy [762631], Jordandia [572139], BlackWaterCorporation [160416], Elouan [763556], Rodoxia [763818] ... (+15677 more). Warning: TaxBracket: TaxBracket requires a guild. Please select a guild.
- NationOrAllianceOrGuildOrTaxid | "https://politicsandwar.com/index.php?id=15&tax_id=26171" | CompositeQueryComponent [DBNation, DBAlliance, GuildDB, TaxBracket] | No backend match for "https://politicsandwar.com/index.php?id=15&tax_id=26171". Unmatched: https://politicsandwar.com/index.php?id=15&tax_id=26171. Backend options (15687): Viltrum empire [745350], Weona [673189], Italy [761444], Hindu Swaraj [751023], Pakistan99 [752210], The Obsidian Technocracy [762631], Jordandia [572139], BlackWaterCorporation [160416], Elouan [763556], Rodoxia [763818] ... (+15677 more). Warning: TaxBracket: TaxBracket requires a guild. Please select a guild.
- Role | "@drone" | QueryComponent [Role] | Backend request failed for Role: Role requires a guild. Please select a guild.
- Role | "drone" | QueryComponent [Role] | Backend request failed for Role: Role requires a guild. Please select a guild.
- Role | "672263980193939469" | QueryComponent [Role] | Backend request failed for Role: Role requires a guild. Please select a guild.
- Set<Category> | "interview,test,info" | QueryComponent [Category] | Backend request failed for Category: Category requires a guild. Please select a guild.
- Set<Member> | "*" | QueryComponent [Member] | Backend request failed for Member: Member requires a guild. Please select a guild.
- Set<MembershipChangeReason> | "RECRUITED" | SetInput | Expected pasted set output RECRUITED, got (empty).
- Set<NationOrAllianceOrGuildOrTaxid> | "borg,AA:Singularity,672217848311054346,tax_id=26171" | CompositeQueryComponent [DBNation, DBAlliance, GuildDB, TaxBracket] | No backend match for "borg,AA:Singularity,672217848311054346,tax_id=26171". Unmatched: tax_id=26171. Backend options (15687): Viltrum empire [745350], Weona [673189], Italy [761444], Hindu Swaraj [751023], Pakistan99 [752210], The Obsidian Technocracy [762631], Jordandia [572139], BlackWaterCorporation [160416], Elouan [763556], Rodoxia [763818] ... (+15677 more). Warning: TaxBracket: TaxBracket requires a guild. Please select a guild.
- Set<Role> | "@drone,@cube" | QueryComponent [Role] | Backend request failed for Role: Role requires a guild. Please select a guild.
- Set<SpreadSheet> | "sheet:1X2Y3Z4, sheet:9A8B7C6D" | SetInput | Expected pasted set output sheet:1X2Y3Z4,sheet:9A8B7C6D, got (empty).
- String[GuildCoalition] | "dnr" | QueryComponent [String[GuildCoalition]] | Backend request failed for String[GuildCoalition]: String[GuildCoalition] requires a guild. Please select a guild.
- TaxBracket | "26171" | QueryComponent [TaxBracket] | Backend request failed for TaxBracket: TaxBracket requires a guild. Please select a guild.
- TaxBracket | "tax_id=26171" | QueryComponent [TaxBracket] | Backend request failed for TaxBracket: TaxBracket requires a guild. Please select a guild.
- TaxBracket | "https://politicsandwar.com/index.php?id=15&tax_id=26171" | QueryComponent [TaxBracket] | Backend request failed for TaxBracket: TaxBracket requires a guild. Please select a guild.
- TextChannel | "#xdn" | QueryComponent [TextChannel] | Backend request failed for TextChannel: TextChannel requires a guild. Please select a guild.
- TextChannel | "672310912090243092" | QueryComponent [TextChannel] | Backend request failed for TextChannel: TextChannel requires a guild. Please select a guild.
- TextChannel | "<#672310912090243092>" | QueryComponent [TextChannel] | Backend request failed for TextChannel: TextChannel requires a guild. Please select a guild.
- Treaty | "1234:5678" | QueryComponent [Treaty] | No backend match for "1234:5678". Unmatched: 1234:5678. Backend options (558): EXTENSION:Paddys Pub/AA:14968 [33310], EXTENSION:House Targaryen I/Bad Banking Business by Boris [33376], NAP:Defensive Treaty Organization/AA:14120 [31331], MDOAP:United Socialist Nations/Paddys Pub [32716], MDOAP:Singularity/House Stark [32651], EXTENSION:House Targaryen I/Freedom Fighters of Orbis [33574], MDOAP:Federated States of Orbis/The Fremen [31200], MDP:AA:14254/The Rising Coast [31727], MDOAP:Singularity/The Fighting Pacifists [32650], OFFSHORE:Melbourne Commune/United Socialist Nations [33309] ... (+548 more).
- User | "Borg" | QueryComponent [User] | No backend match for "Borg". Unmatched: Borg. Backend options (247): cadn [228928965845188608], imgnAI [1054891522786611231], epicbeetle626 [501191012493033482], assisaki [1051851858735534141], dr.rush [217897994375266304], booboo5298 [1123729132379971656], Ticket Tool [557628352828014614], therealiodinamacer [974805584845099028], pwmernal [1338479826637557760], johan27 [236027696780541953] ... (+237 more).

## Unsupported Or Skipped

- ChatModel | "gpt-4o-mini" | UnknownType | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput.
- DataQueryMode | "PLAN" | UnknownType | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput.
- ExecuteMode | "VALIDATE" | UnknownType | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput.
- ImageType | "CLEAR" | UnknownType | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput.
- ImageType | "CAPTCHA_NORMAL" | UnknownType | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput.
- SelectionAlias | "nation:*,#cities>10" | UnknownType | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput. | unsupported: Type is not currently supported by ArgInput.
