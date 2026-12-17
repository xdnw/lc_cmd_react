import { describe, expect, it } from "vitest";
import { accessRoleIdentities, accessRoleOptions, decodeAccessMember, decodeAccessNation, manualMaskValues, memberAccessQuery, memberMatchesNation, nationAccessQuery } from "./memberAccessModel";

const user = "900000000000000201";
const role = "900000000000000401";
const mapped = [user, "Mira", "Mira", ["Visitor"], 92001, "Alder Reach"];
const read = (row: unknown[], roleId?: string) => ({ cells: [memberAccessQuery(user, roleId).columns, row] });

describe("targeted member access", () => {
    it("reads exact guild identity and registration, including null nation and absent member", () => {
        expect(decodeAccessMember(read(mapped), user)).toMatchObject({ id: user, nationId: 92001, roles: ["Visitor"] });
        expect(decodeAccessMember(read([user, "Mira", "Mira", [], null, null]), user)).toMatchObject({ nationId: null, effectiveName: "Mira" });
        expect(decodeAccessMember(read([user, "Mira", null, [], 92001, "Alder Reach"]), user)).toMatchObject({ effectiveName: null });
        expect(decodeAccessNation({cells:[nationAccessQuery(92001).columns,[92001,"Alder Reach",null]]},92001).userId).toBeNull();
    });
    it("fails closed on precision loss, wrong subjects, column errors and inconsistent linked nation", () => {
        for (const row of [[Number(user),...mapped.slice(1)], ["900000000000000202",...mapped.slice(1)], [...mapped.slice(0,4),null,"Alder Reach"]]) {
            expect(() => decodeAccessMember(read(row), user)).toThrow();
        }
        expect(() => decodeAccessMember({ ...read(mapped), errors:[{col:4,row:0,msg:"Denied"}]},user)).toThrow();
        expect(memberMatchesNation(decodeAccessMember(read(mapped), user), { id: 92002, name:"Other", userId:user })).toBe(false);
    });
    it("uses role membership by ID rather than name and emits only the exact guild member selector", () => {
        const member = decodeAccessMember(read([...mapped,false],role),user,role);
        expect(member.hasRole).toBe(false);
        expect(manualMaskValues(member, role, true)).toEqual({members:"<@"+user+">",role,value:"true",toggleMaskFromOthers:"false"});
        expect(manualMaskValues(member, role, false)?.value).toBe("false");
        expect(manualMaskValues({...member,nationId:null,nationName:null},role,true)).toEqual({members:"<@"+user+">",role,value:"true",toggleMaskFromOthers:"false"});
        expect(manualMaskValues({...member,effectiveName:null},role,true)).toBeNull();
        expect(manualMaskValues(member,"*",true)).toBeNull();
        expect(manualMaskValues(member,"",true)).toBeNull();
    });
    it("distinguishes duplicate role names without inferring an ID from a name", () => {
        const duplicate = "900000000000000402", unique = "900000000000000403";
        const directory = { [role]: "Visitor", [duplicate]: "Visitor", [unique]: "Recruit", [user]: "@everyone" };
        expect(accessRoleIdentities(["Visitor","Recruit","Unknown"], directory, user)).toEqual([
            {name:"Visitor",id:undefined}, {name:"Recruit",id:unique}, {name:"Unknown",id:undefined},
        ]);
        expect(accessRoleOptions(directory, user)).toEqual([
            {value:unique,label:"Recruit"}, {value:role,label:"Visitor · "+role}, {value:duplicate,label:"Visitor · "+duplicate},
        ]);
        expect(manualMaskValues(decodeAccessMember(read(mapped),user),"<@"+role+">",true)).toBeNull();
    });
});
