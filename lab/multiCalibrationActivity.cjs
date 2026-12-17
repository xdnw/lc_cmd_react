// Offline evaluator: consume the exact frontend activity functions, not a second scoring model.
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.resolve(__dirname, "../src/pages/a2/nation");
function load(name, deps = {}) {
    const source = fs.readFileSync(path.join(root, name + ".ts"), "utf8");
    const js = ts.transpileModule(source, {compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022
    }}).outputText;
    const exports = {};
    new Function("exports", "require", js)(exports, name => {
        if (!(name in deps)) throw new Error("Unexpected dependency: " + name);
        return deps[name];
    });
    return exports;
}
const pair = load("multiPairActivity");
const matches = load("multiActivityMatches", {"./multiPairActivity": pair});
const rows = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const groups = new Set(rows.filter(r => r.kind === "comparison").map(r=>r.matchedGroup));
const result = {};
function tally(key, metrics, match, uid) {
    const r=result[key]??={pairs:0, comparable:0, coactivity:0, adjacent:0, sharedUid:0,
        bothFreshUid:0, timingAndSharedUid:0, timingWithoutSharedUid:0, matchedChanges:0, timingAndMatchedChanges:0};
    r.pairs++;
    if(metrics?.comparable) r.comparable++;
    if(match==="coactivity") r.coactivity++;
    if(match==="adjacent") r.adjacent++;
    r.sharedUid+=uid.shared_uid;
    r.bothFreshUid+=uid.both_fresh;
    r.matchedChanges+=uid.matched_change_two_dates;
    if(match) {
        if(uid.shared_uid) r.timingAndSharedUid++;
        if(uid.both_fresh&&!uid.shared_uid) r.timingWithoutSharedUid++;
        if(uid.matched_change_two_dates) r.timingAndMatchedChanges++;
    }
}
const evaluated = new Map();
for(const r of rows) {
    const ctx=pair.createPairActivityContext(r.firstTurn,r.turnCount);
    const a=pair.preparePairActivity({nationId:1, ...r.a},ctx);
    const b=pair.preparePairActivity({nationId:2, ...r.b},ctx);
    const m=a&&b?pair.comparePairActivity(a,b,ctx):null;
    const match=m?matches.activityMatchKind(m):null;
    tally(r.kind,m,match,r.uid);
    evaluated.set(r.kind+":"+r.matchedGroup,{r,m,match});
    if(r.kind==="linked_case"&&groups.has(r.matchedGroup)) tally("matched_linked_case",m,match,r.uid);
}
for(const [a,b] of [["network_case","network_comparison"],["anchor_case","anchor_alternative"]]) {
    for(const {r,m,match} of evaluated.values()) {
        if(r.kind!==a || !m?.comparable)continue;
        const other=evaluated.get(b+":"+r.matchedGroup);
        if(!other?.m?.comparable)continue;
        tally(a+"_both_comparable",m,match,r.uid);
        tally(b+"_both_comparable",other.m,other.match,other.r.uid);
    }
}
console.log(JSON.stringify({activity_exact_frontend_model:result}));
