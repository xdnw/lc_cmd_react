"""Read-only offline multi-evidence study; invoked by tools/multi-calibration.ps1.

The wrapper holds read-share-only handles on the old snapshot. Only the
explicit --current-uid option uses scoped, normal read-only SQLite statements
against the current cache. No raw reasons, account IDs or UID bytes are printed
or written to disk. Anonymous activity comparison inputs are temporary.
"""
import collections
import itertools
from contextlib import contextmanager
import datetime as dt
import json
from pathlib import Path
import re
import sqlite3
import sys
import time
import random
import base64
import os

UTC = dt.timezone.utc
DAY = 86_400_000
LINK_PREFIX = re.compile(r"^Link to ban of nation:\s*(\d+)", re.I)
NATION_LINK = re.compile(r"(?:politicsandwar\.com|test\.politicsandwar\.com)/nation/id=(\d+)", re.I)
LABELS = {
    "multi account": re.compile(r"\b(?:multi[- ]?accounts?|multi[- ]?accounting|multiple\s+(?:nation|account)s?)\b", re.I),
    "multi": re.compile(r"\bmultis?\b", re.I),
    "ban evasion": re.compile(r"\b(?:ban evasion|evading (?:a |the )?ban)\b", re.I),
    "same network": re.compile(r"\b(?:same network|same ip|shared ip|shared network)\b", re.I),
}
def date(ms):
    return dt.datetime.fromtimestamp(ms / 1000, UTC).date().isoformat() if ms else None
def open_ro(root, name):
    p = root / name
    assert not any(Path(str(p)+s).exists() for s in ("-wal","-shm","-journal")), "Sidecar present"
    c = sqlite3.connect(p.as_uri()+"?mode=ro&immutable=1", uri=True)
    c.execute("PRAGMA query_only=ON")
    c.execute("PRAGMA temp_store=MEMORY")
    return c
def columns(c, table):
    # Only known schema names (never inspect unrelated credential tables).
    return {row[1].lower() for row in c.execute(f"PRAGMA table_info({table})")}
def out(**data):
    print(json.dumps(data, sort_keys=True), flush=True)

@contextmanager
def guarded_live_read(path, metrics, row_budget):
    """Ordinary read-only rollback-journal SQLite, short autocommit reads.
    Abort the entire caller dataset on sidecars, contention or any budget.
    The progress budget limits VM work even when the result filter is sparse.
    """
    path=Path(path)
    with path.open("rb") as f:header=f.read(100)
    if header[:16]!=b"SQLite format 3\x00" or header[18:20]!=b"\x01\x01":
        raise RuntimeError("Expected rollback-journal SQLite database")
    def sidecar():
        return any(Path(str(path)+s).exists() for s in ("-wal","-shm","-journal"))
    if sidecar():raise RuntimeError("Active journal or other sidecar at start; refused")
    conn=sqlite3.connect(path.as_uri()+"?mode=ro&cache=private",uri=True,timeout=0,isolation_level=None)
    started=time.monotonic()
    metrics.update(rows_returned=0,max_query_ms=0.0)
    def query(sql,args=(),count=False):
        if time.monotonic()-started>25 or metrics["rows_returned"]>=row_budget:
            raise RuntimeError("Read budget exceeded; partial set discarded")
        if sidecar():raise RuntimeError("Writer journal observed; partial set discarded")
        t=time.monotonic()
        conn.set_progress_handler(lambda:int(time.monotonic()-t>0.035),1000)
        cursor=None
        try:
            cursor=conn.execute(sql,args)
            result=cursor.fetchall()
        finally:
            if cursor is not None:cursor.close()
            conn.set_progress_handler(None,0)
        elapsed=time.monotonic()-t
        metrics["max_query_ms"]=max(metrics["max_query_ms"],elapsed*1000)
        if elapsed>0.1:raise RuntimeError("Read statement exceeded 100ms; stopping")
        if count:
            metrics["rows_returned"]+=len(result)
            if metrics["rows_returned"]>row_budget:raise RuntimeError("Row budget exceeded; partial set discarded")
            time.sleep(0.005)
        return result
    try:
        query("PRAGMA query_only=ON")
        query("PRAGMA temp_store=MEMORY")
        if query("PRAGMA journal_mode")[0][0] not in ("delete","truncate","persist"):
            raise RuntimeError("Unexpected journal mode; refused")
        yield query
    finally:
        metrics["max_query_ms"]=round(metrics["max_query_ms"],2)
        metrics["seconds"]=round(time.monotonic()-started,2)
        conn.close()

def read_current_uid(path, cutoff, subjects, floor):
    """Read only the UUIDS covering index; no reverse lookups or full scan."""
    histories=collections.defaultdict(list)
    uid_ids={}
    metrics={"batches":0,"historical_rows":0}
    with guarded_live_read(path,metrics,100_000) as query:
        if not {"nation_id","uuid","date"} <= {r[1].lower() for r in query("PRAGMA table_info(UUIDS)")}:
            raise RuntimeError("Unexpected UID schema")
        # Primary key order uses the covering index; a scan or sort would
        # lengthen shared locks, so fail rather than attempt an unindexed path.
        sql_template = "SELECT nation_id,uuid,date FROM UUIDS WHERE nation_id IN ({}) AND (nation_id,uuid,date)>(?,?,?) AND date>=? AND date<? ORDER BY nation_id,uuid,date LIMIT 512"
        sql = sql_template.format("?")
        plan = query("EXPLAIN QUERY PLAN "+sql, (1,0,b"",0,floor,cutoff))
        if not any("COVERING INDEX" in str(r[3]).upper() and "SEARCH" in str(r[3]).upper() for r in plan):
            raise RuntimeError("UID query does not use covering index")
        ids=sorted(subjects)
        metrics["requested_nations"]=len(ids)
        for offset in range(0,len(ids),32):
            group=ids[offset:offset+32]
            sql=sql_template.format(",".join("?" for _ in group))
            key=(0,b"",0)
            while True:
                batch=query(sql,(*group,*key,floor,cutoff),count=True)
                metrics["batches"]+=1
                for nid,raw,when in batch:
                    uid=uid_ids.setdefault(raw,len(uid_ids))
                    histories[nid].append((when,uid))
                    metrics["historical_rows"]+=1
                if len(batch)<512: break
                key=batch[-1]
        metrics["distinct_historical_uid_values"]=len(uid_ids)
        metrics["historical_nations"]=len(histories)
    out(current_uid_read=metrics, historical_cutoff=date(cutoff), historical_floor=date(floor),
        consistency="bounded statements; not atomic across batches")
    return histories


def read_current_bans(path):
    # Small ban-only table. PK keyset pagination (not date scan/sort).
    # Excludes Discord IDs, never emits raw reasons or nation IDs.
    rows=[]
    metrics={"batches":0}
    with guarded_live_read(path,metrics,16_000) as query:
        sql="SELECT nation_id,reason,date,days_left FROM banned_nations WHERE nation_id>? ORDER BY nation_id LIMIT 128"
        if not any("SEARCH" in str(r[3]).upper() and "INDEX" in str(r[3]).upper() for r in query("EXPLAIN QUERY PLAN "+sql,(0,))):
            raise RuntimeError("Ban query does not use the nation-ID index")
        cursor=0
        while True:
            part=query(sql,(cursor,),count=True)
            metrics["batches"]+=1
            rows.extend(part)
            if len(part)<128:break
            cursor=part[-1][0]
    out(current_ban_read=metrics)
    return rows

def report_edge_in_window(observations, cutoff):
    """A cached row is a candidate lead only. Require last shared access and
    the report's last retrieval to both precede the cutoff, within the window."""
    return any(cutoff-90*DAY <= access <= fetched < cutoff
               for access,fetched in observations)


def read_report_candidates(path, families, survivors, rng):
    """Enrich a bounded survivor sample with prior cached report neighbors.
    Query only selected sender IDs, not reverse IP/UID membership. Never fetch
    reports, or choose a comparison based on a post-cutoff report. This is not
    a prevalence sample. Actual pre-cutoff UID overlap is matched separately."""
    subjects={n for _,links in families for pair in links for n in pair}
    source_sample=set(rng.sample(sorted(survivors),min(1200,len(survivors))))
    dates_by_case={n:t for t,links in families for pair in links for n in pair}
    first=min(t for t,_ in families)-90*DAY
    last=max(t for t,_ in families)
    sources=sorted(subjects|source_sample)
    report_dates={}
    leads=collections.defaultdict(list)
    metrics={"requested_sources":len(sources),"report_date_batches":0,"network_batches":0,"network_rows":0}
    with guarded_live_read(path,metrics,30_000) as query:
        date_template="SELECT id,date FROM MultiReportLastUpdated WHERE id IN ({})"
        edge_template="SELECT id1,id2,lastAccessFromSharedIP FROM NetworkRow2 WHERE id1 IN ({}) AND (id1,id2)>(?,?) ORDER BY id1,id2 LIMIT 512"
        def check_plan(sql,args,table):
            plan=[str(r[3]).upper() for r in query("EXPLAIN QUERY PLAN "+sql,args)]
            if not any("SEARCH" in p and table.upper() in p for p in plan) or any("SCAN " in p or "TEMP B-TREE" in p for p in plan):
                raise RuntimeError("Report query lacks bounded indexed source lookup: "+table)
        # Verify the actual multi-ID query shape, including pagination order.
        for offset in range(0,len(sources),32):
            batch=sources[offset:offset+32]
            marks=",".join("?" for _ in batch)
            sql=date_template.format(marks)
            if offset==0:check_plan(sql,batch,"MultiReportLastUpdated")
            rows=query(sql,batch,count=True)
            metrics["report_date_batches"]+=1
            for n,t in rows:
                if first<=t<dates_by_case.get(n,last):
                    report_dates[n]=t
        eligible=sorted(report_dates)
        metrics["prior_report_sources"]=len(eligible)
        metrics["prior_case_sources"]=len(subjects&report_dates.keys())
        for offset in range(0,len(eligible),32):
            group=eligible[offset:offset+32]
            sql=edge_template.format(",".join("?" for _ in group))
            key=(0,0)
            if offset==0:check_plan(sql,(*group,*key),"NetworkRow2")
            while True:
                rows=query(sql,(*group,*key),count=True)
                metrics["network_batches"]+=1
                metrics["network_rows"]+=len(rows)
                for source,target,access in rows:
                    fetched=report_dates[source]
                    if target in survivors and target!=source and first<=access<=fetched:
                        if source not in subjects or report_edge_in_window([(access,fetched)],dates_by_case[source]):
                            leads[source].append((target,access,fetched))
                if len(rows)<512:break
                key=rows[-1][:2]
    # Fixed per-source random quota before UID data is read. Reserve capacity
    # for case-anchor alternatives separately from independent comparisons.
    case_edges=[]
    other_edges=[]
    for source,rows in sorted(leads.items()):
        is_case=source in subjects
        chosen=rng.sample(rows,min(24 if is_case else 8,len(rows)))
        for target,access,fetched in chosen:
            (case_edges if is_case else other_edges).append((source,target,access,fetched))
    controls=set()
    edges=collections.defaultdict(list)
    def admit(items,limit):
        rng.shuffle(items)
        for source,target,access,fetched in items:
            extra=({source,target}&survivors)-controls
            if len(controls)+len(extra)>limit:continue
            controls.update(extra)
            edges[tuple(sorted((source,target)))].append((access,fetched))
    admit(case_edges,750)
    admit(other_edges,2500)
    out(current_report_candidate_read=metrics,report_sources_with_eligible_rows=len(leads),
        candidate_case_anchor_pairs=sum(bool(subjects&set(p)) for p in edges),
        candidate_independent_pairs=sum(not subjects&set(p) for p in edges),
        candidate_control_nations=len(controls),
        selection="pre-cutoff cached report leads, per-source random quotas; not a prevalence sample")
    return controls,edges


def read_current_activity(path, chosen):
    # Query only the actual chosen dyads and their historical windows.
    # The extra 90d establishes observable history before the comparison
    # where cached; uncertainty about creation remains.
    windows=set()
    for _,_,when,a,b,_,_ in chosen:
        last=when//7_200_000
        for n in (a,b):windows.add((n,last))
    metrics={"batches":0}
    result={}
    with guarded_live_read(path,metrics,100_000) as query:
        sql="SELECT turn FROM ACTIVITY WHERE nation=? AND turn>=? AND turn<? ORDER BY turn"
        if not any("SEARCH" in str(r[3]).upper() and "COVERING INDEX" in str(r[3]).upper() for r in query("EXPLAIN QUERY PLAN "+sql,(1,0,1))):
            raise RuntimeError("Activity query does not use the covering index")
        for n,last in sorted(windows):
            turns=[t for (t,) in query(sql,(n,last-2160,last),count=True)]
            metrics["batches"]+=1
            result[n,last]=activity_window(turns,last-1080,last)
    out(current_activity_read=metrics,activity_windows=len(windows),activity_windows_with_records=sum(bool(v) for v in result.values()))
    return result

def coverage(histories, explicit):
    times=[when for rows in histories.values() for when,_ in rows]
    out(historical_uid_nations=len(histories),historical_uid_rows=len(times),
        historical_uid_span=[date(min(times)),date(max(times))] if times else [],
        direct_multi_case_dates=len(explicit),
        direct_multi_with_preban_uid=sum(any(t<when for t,u in histories.get(nid,())) for nid,when in explicit if when),
        direct_multi_with_two_preban_observations=sum(sum(t<when for t,u in histories.get(nid,()))>=2 for nid,when in explicit if when))


def pair_cases(bans):
    direct={}
    for nid,reason,when,_ in bans:
        if when and not LINK_PREFIX.match(reason or ""):
            direct[nid]=min(when,direct.get(nid,when))
    pairs={}
    excluded={nid for nid,_,_,_ in bans}
    for nid,reason,when,_ in bans:
        reason=reason or ""
        if LINK_PREFIX.match(reason) or not when: continue
        if not (LABELS["multi account"].search(reason) or LABELS["multi"].search(reason)): continue
        for target in set(map(int,NATION_LINK.findall(reason))) - {nid}:
            excluded.add(target)
            key=tuple(sorted((nid,target)))
            cutoff=min(when,direct.get(target,when))
            pairs[key]=min(cutoff,pairs.get(key,cutoff))
    return pairs,excluded

def sample_comparators(c, excluded, rng, limit=2500):
    # Old snapshot's current nations; survivor bias is explicitly retained.
    tables=[r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND lower(name) LIKE 'nation%'")]
    for name in tables:
        if not re.fullmatch(r"[A-Za-z0-9_]+",name): continue
        cols=columns(c,name)
        if "nation_id" not in cols: continue
        if not cols.intersection({"nation","nation_name","name","leader","leader_name","date_created","datecreated"}): continue
        candidates=[nid for (nid,) in c.execute(f"SELECT nation_id FROM {name}") if isinstance(nid,int) and nid not in excluded and nid>0]
        if len(candidates)>=100:
            out(comparison_pool_table=name,unbanned_snapshot_candidates=len(candidates))
            return set(rng.sample(sorted(set(candidates)), min(limit,len(set(candidates)))))
    out(comparison_pool="no matching current-nation snapshot table",candidate_schema_names=tables)
    return set()

def uid_window(history, cutoff, days=90):
    start=cutoff-days*DAY
    groups=collections.defaultdict(set)
    for t,u in history:
        if t<cutoff: groups[t].add(u)
    older=[t for t in groups if t<start]
    prev=None
    seen=set()
    fresh=set()
    times=collections.defaultdict(list)
    trans=collections.defaultdict(list)
    if older:
        boundary=groups[max(older)]
        seen.update(boundary)
        if len(boundary)==1: prev=next(iter(boundary))
    for t in sorted(t for t in groups if t>=start):
        here=groups[t]
        seen.update(here)
        fresh.update(here)
        if len(here)!=1:
            prev=None
            continue
        u=next(iter(here))
        times[u].append(t)
        if prev is not None and prev!=u: trans[(prev,u)].append(t)
        prev=u
    return seen,fresh,times,trans

def matched_dates(a,b):
    i=j=0; dates=set()
    while i<len(a) and j<len(b):
        if abs(a[i]-b[j])<=DAY:
            dates.add(max(a[i],b[j])//DAY)
            i+=1;j+=1
        elif a[i]<b[j]: i+=1
        else: j+=1
    return dates

def pair_metrics(a,b):
    x,xf,xt,xc=a
    y,yf,yt,yc=b
    shared=x&y
    near=set()
    recurrence=set()
    for u in shared: near|=matched_dates(xt.get(u,()),yt.get(u,()))
    for tr in xc.keys()&yc.keys(): recurrence|=matched_dates(xc[tr],yc[tr])
    return {"pairs":1, "both_history":int(bool(x and y)), "both_fresh":int(bool(xf and yf)),
            "shared_uid":int(bool(shared)), "fresh_same_uid":int(bool(xf&yf)),
            "two_shared_uid":int(len(shared)>=2), "near_observation_two_dates":int(len(near)>=2),
            "both_changes":int(bool(xc and yc)), "matched_change_two_dates":int(len(recurrence)>=2)}

def measure(histories,pairs,control_ids,rng):
    # Comparison: same cutoff and window, both sides have a similar count of
    # observed UID changes/values. Snapshot survivors without cached bans are
    # not verified negatives. No population rarity is estimated from this sample.
    for days in (30,90):
        case_total=collections.Counter()
        case_comparable=collections.Counter()
        controls=collections.Counter()
        matched_cases=collections.Counter()
        matched=0
        dates=set()
        unique_controls=set()
        enough_cases=[]
        for (a,b),cutoff in sorted(pairs.items(),key=lambda p:p[1]):
            aw=uid_window(histories.get(a,()),cutoff,days)
            bw=uid_window(histories.get(b,()),cutoff,days)
            m=pair_metrics(aw,bw)
            case_total.update(m)
            if m["both_fresh"]:
                case_comparable.update(m)
                enough_cases.append(((a,b),cutoff,aw,bw,m))
        def bucket(w):
            n=sum(map(len,w[2].values()))
            return min(4,n.bit_length())
        for (a,b),cutoff,aw,bw,m in enough_cases:
            # Randomized bounded pool search, same cutoff, exact observation
            # count bucket, both fresh. Do not use known ban subjects as controls.
            desired=[bucket(aw),bucket(bw)]
            picked=[]
            shuffled=list(control_ids)
            rng.shuffle(shuffled)
            for c in shuffled:
                if len(picked)==2: break
                w=uid_window(histories.get(c,()),cutoff,days)
                if w[1] and bucket(w)==desired[len(picked)]:
                    picked.append((c,w))
            if len(picked)!=2: continue
            controls.update(pair_metrics(picked[0][1],picked[1][1]))
            matched_cases.update(m)
            matched+=1
            dates.add(date(cutoff)[:7])
            unique_controls.update([picked[0][0],picked[1][0]])
        out(window_days=days, explicit_link_cases=case_total, both_fresh_cases=case_comparable,
            matched_case_subset=matched_cases, matched_unlabeled_comparisons=controls,
            matched_pairs=matched, unique_comparison_nations=len(unique_controls),distinct_case_months=len(dates))


def activity_rows(nations, subjects, floor, cutoff):
    if not {"nation","turn"} <= columns(nations,"ACTIVITY"):
        out(activity="old snapshot missing expected activity schema")
        return {}
    lo=floor//7_200_000
    hi=cutoff//7_200_000
    sql="SELECT turn FROM ACTIVITY WHERE nation=? AND turn>=? AND turn<? ORDER BY turn"
    plan=nations.execute("EXPLAIN QUERY PLAN "+sql,(1,lo,hi)).fetchall()
    if not any("SEARCH" in str(r[3]).upper() and "INDEX" in str(r[3]).upper() for r in plan):
        out(activity="activity index unavailable; skipped")
        return {}
    histories={}
    for nid in sorted(subjects):
        histories[nid]=[t for (t,) in nations.execute(sql,(nid,lo,hi))]
    out(activity_subjects=len(histories),activity_with_records=sum(bool(t) for t in histories.values()),
        activity_turns=sum(map(len,histories.values())),activity_start=date(lo*7_200_000),activity_end=date(hi*7_200_000))
    return histories

def activity_window(turns, first, last):
    # A first recorded activity is a lower bound on observable history, not
    # evidence that the nation was created at that time.
    if not turns or turns[0]>=last: return None
    values=[t for t in turns if first<=t<last]
    if not values: return None
    bits=bytearray((last-first+7)//8)
    for t in values:
        i=t-first;bits[i//8] |= 1<<(i%8)
    return {"activityBits":base64.b64encode(bits).decode(),
        "createdAtMs":max(first,turns[0])*7_200_000,"turns":len(values),
        "days":len({t//12 for t in values}),"available":last-max(first,turns[0])}

def build_activity_comparisons(nations,histories,pairs,controls,floor,cutoff,rng):
    acts=activity_rows(nations,set(controls)|{n for p in pairs for n in p},floor,cutoff)
    if not acts: return
    output=[]
    matched=0
    def bucket(v):
        return (v["turns"].bit_length(),v["days"].bit_length(),min(3,v["available"]//270))
    def record(first,last,aw,bw,uw,vw,kind,group):
        return {"firstTurn":first,"turnCount":last-first,"a":aw,"b":bw,"uid":pair_metrics(uw,vw),"kind":kind,"matchedGroup":group}
    for i,((a,b),when) in enumerate(sorted(pairs.items(),key=lambda item:item[1])):
        last=when//7_200_000
        first=last-1080
        aw=activity_window(acts.get(a,()),first,last)
        bw=activity_window(acts.get(b,()),first,last)
        if not aw or not bw: continue
        uw=uid_window(histories.get(a,()),when)
        vw=uid_window(histories.get(b,()),when)
        eligible=[]
        # Age unknown for many deleted cases. Match counts/days and available
        # observation duration; do not claim actual nation-age matching.
        targets=[bucket(aw),bucket(bw)]
        pool=list(controls);rng.shuffle(pool)
        for n in pool:
            w=activity_window(acts.get(n,()),first,last)
            if w and bucket(w)==targets[len(eligible)]:
                v=uid_window(histories.get(n,()),when)
                eligible.append((w,v,n))
                if len(eligible)==2: break
        output.append(record(first,last,aw,bw,uw,vw,"linked_case",i))
        if len(eligible)==2:
            matched+=1
            output.append(record(first,last,eligible[0][0],eligible[1][0],eligible[0][1],eligible[1][1],"comparison",i))
    # This anonymous, transient file contains no real nation IDs or UID bytes.
    # The wrapper deletes it and the temp directory in finally.
    if output:
        dest=Path(os.environ["TEMP"])/"multi-activity-anonymous.json"
        with dest.open("w",encoding="utf-8") as f: json.dump(output,f,separators=(",",":"))
        out(activity_case_pairs=sum(r["kind"]=="linked_case" for r in output),activity_matched_pairs=matched)

def shared_uid_controls(histories,pairs,controls,rng):
    """Conditional comparison, not a true-negative rate. Bounded random sample
    is small; count actual other observed-shared-UID dyads without a global scan."""
    linked=collections.Counter(); comparison=collections.Counter()
    matched=0; unique=set()
    for (a,b),when in pairs.items():
        aw=uid_window(histories.get(a,()),when)
        bw=uid_window(histories.get(b,()),when)
        if not aw[1]&bw[1]: continue
        target=pair_metrics(aw,bw)
        possible=collections.defaultdict(list)
        profiles={}
        for n in controls:
            w=uid_window(histories.get(n,()),when)
            if not w[1]:continue
            profiles[n]=w
            for u in w[1]: possible[u].append(n)
        # Require similar fresh UID observation counts on each side, not equal
        # values or recurrence, which are the evidence being evaluated.
        def bucket(w): return min(4,sum(map(len,w[2].values())).bit_length())
        desired=sorted([bucket(aw),bucket(bw)])
        candidates=set()
        for members in possible.values():
            for i,x in enumerate(members):
                for y in members[i+1:]:
                    if sorted([bucket(profiles[x]),bucket(profiles[y])])==desired:
                        candidates.add(tuple(sorted((x,y))))
        if not candidates: continue
        x,y=rng.choice(sorted(candidates))
        unique.add((x,y))
        matched+=1
        linked.update(target)
        comparison.update(pair_metrics(profiles[x],profiles[y]))
    out(shared_uid_conditioned_case_pairs=matched,distinct_comparison_pairs=len(unique),
        case_subset=linked,unlabeled_shared_uid_comparisons=comparison)

def linked_families(pairs):
    # Conservative dependence groups, not assertions of common ownership.
    parent={}
    def root(n):
        parent.setdefault(n,n)
        while parent[n]!=n:
            parent[n]=parent[parent[n]]
            n=parent[n]
        return n
    for a,b in pairs:
        x,y=root(a),root(b)
        parent[max(x,y)]=min(x,y)
    families=collections.defaultdict(list)
    for pair,t in pairs.items():
        families[root(pair[0])].append((pair,t))
    return [(min(t for _,t in links),sorted(pair for pair,_ in links)) for links in families.values()]

def conditioned_study(nations, histories, families, controls, floor, cutoff, rng, current_activity_path=None, report_edges=None):
    # Conditional on a freshly shared UID in the SAME 90-day period.
    # Use at most one randomly selected eligible dyad per linked-ban family.
    # Keep the comparison nations disjoint within each cohort; never match on
    # the outcome (additional UID matches, coordinated changes or activity).
    all_cases=collections.Counter()
    counts=collections.Counter()
    support=collections.defaultdict(collections.Counter)
    chosen=[]
    used=set()
    used_alternatives=set()
    def window(n,t): return uid_window(histories.get(n,()),t)
    def bucket(w): return min(6,sum(map(len,w[2].values())).bit_length())
    def dist(a,b): return abs(bucket(a)-bucket(b))
    def metrics(a,b):
        m=pair_metrics(a,b)
        m["both_multiple_fresh"]=int(len(a[1])>=2 and len(b[1])>=2)
        m["multiple_fresh_shared"]=int(len(a[1]&b[1])>=2)
        return m
    def record(kind, group, when, a,b,aw,bw,groups):
        chosen.append((kind,group,when,a,b,aw,bw))
        counts[kind]+=1
        common=aw[1]&bw[1]
        # Neither the random nor report-enriched sample is a population census.
        others=set().union(*(groups.get(u,set()) for u in common))-{a,b}
        support[kind]["other_sample_members_0" if not others else "other_sample_members_1_2" if len(others)<=2 else "other_sample_members_3plus"]+=1
    controls=set(controls)
    families=sorted(families)
    for i,(when,links) in enumerate(families):
        counts["families"]+=1
        eligible=[]
        fresh=False
        for a,b in links:
            aw,bw=window(a,when),window(b,when)
            fresh|=bool(aw[1] and bw[1])
            if aw[1]&bw[1]: eligible.append((a,b,aw,bw))
        counts["families_both_fresh"]+=fresh
        if not eligible: continue
        counts["families_fresh_shared"]+=1
        a,b,aw,bw=rng.choice(eligible)
        all_cases.update(metrics(aw,bw))
        profiles={}
        groups=collections.defaultdict(set)
        for n in sorted(controls):
            w=window(n,when)
            if not w[1]:continue
            profiles[n]=w
            for u in w[1]:groups[u].add(n)
        prior_edges=None
        if report_edges is not None:
            prior_edges={p for p,observations in report_edges.items() if report_edge_in_window(observations,when)}
            independent_edges={p for p in prior_edges if p[0] in controls and p[1] in controls}
            both_fresh_edges={p for p in independent_edges if p[0] in profiles and p[1] in profiles}
            shared_edges={p for p in both_fresh_edges if profiles[p[0]][1]&profiles[p[1]][1]}
            # Sums over eligible case periods (edges may recur).
            counts["report_independent_edge_periods"]+=len(independent_edges)
            counts["report_both_fresh_edge_periods"]+=len(both_fresh_edges)
            counts["report_shared_fresh_edge_periods"]+=len(shared_edges)
        # Same network as the linked pair: hold one anchor fixed; compare a
        # different survivor with similar observation opportunity.
        alternatives=[]
        for x,y,xw,yw in ((a,b,aw,bw),(b,a,bw,aw)):
            for n in set().union(*(groups.get(u,set()) for u in xw[1]&yw[1]))-used_alternatives:
                if prior_edges is not None and tuple(sorted((x,n))) not in prior_edges:continue
                d=dist(profiles[n],yw)
                if d<=1: alternatives.append((d,x,y,n,xw,yw))
        if alternatives:
            best=min(r[0] for r in alternatives)
            _,x,y,n,xw,yw=rng.choice(sorted((r for r in alternatives if r[0]==best),key=lambda r:r[:4]))
            used_alternatives.add(n)
            counts["anchor_exact_observation_bucket"]+=best==0
            record("anchor_case",i,when,x,y,xw,yw,groups)
            record("anchor_alternative",i,when,x,n,xw,profiles[n],groups)
        # Independent network-conditioned comparison: both accounts are from
        # the comparison sample. Don't expand huge shared networks quadratically.
        candidates=set()
        if prior_edges is not None:
            candidates={p for p in shared_edges if not used.intersection(p)}
        else:
            probes=0
            for members in groups.values():
                fresh_members=sorted(members-used)
                if len(fresh_members)>128:
                    counts["oversize_uid_groups_skipped"]+=1
                    continue
                for x,y in itertools.combinations(fresh_members,2):
                    probes+=1
                    if probes>50_000:break
                    candidates.add((x,y))
                if probes>50_000:
                    counts["candidate_budget_cutoffs"]+=1
                    break
        # Match by opportunity (log bucket). Rank by minimal difference only;
        # random tie-break. Case-specific network is separately evaluated above.
        matches=[]
        for x,y in candidates:
            xw,yw=profiles[x],profiles[y]
            ds=sorted((dist(aw,xw),dist(bw,yw)))
            dr=sorted((dist(aw,yw),dist(bw,xw)))
            d=min(ds,dr,key=lambda d:(max(d),sum(d)))
            if max(d)<=1:matches.append((sum(d),x,y))
        if matches:
            best=min(r[0] for r in matches)
            _,x,y=rng.choice(sorted(r for r in matches if r[0]==best))
            used.update((x,y))
            counts["independent_exact_observation_buckets"]+=best==0
            record("network_case",i,when,a,b,aw,bw,groups)
            record("network_comparison",i,when,x,y,profiles[x],profiles[y],groups)
    results=collections.defaultdict(collections.Counter)
    for kind,_,_,_,_,aw,bw in chosen:
        results[kind].update(metrics(aw,bw))
    out(cohort_design="pre-cutoff report-conditioned" if report_edges is not None else "random survivor sample",network_conditioned_counts=counts, all_eligible_family_representatives=all_cases,
        network_conditioned_uid_metrics=results, sampled_other_network_members=support)
    # Reuse the exact frontend activity model on these same dyads. No activity
    # value is used in choosing a comparator. Missing coverage stays missing.
    if not chosen:return
    if current_activity_path:
        try:
            current_acts=read_current_activity(current_activity_path,chosen)
        except (sqlite3.Error, RuntimeError, OSError) as e:
            out(current_activity_read="stopped; no partial dataset used",reason=str(e))
            return
    else:
        acts=activity_rows(nations,{n for _,_,_,a,b,_,_ in chosen for n in (a,b)},floor,cutoff)
    records=[]
    for kind,group,when,a,b,aw,bw in chosen:
        last=when//7_200_000;first=last-1080
        av=current_acts.get((a,last)) if current_activity_path else activity_window(acts.get(a,()),first,last)
        bv=current_acts.get((b,last)) if current_activity_path else activity_window(acts.get(b,()),first,last)
        if not av or not bv: continue
        records.append({"firstTurn":first,"turnCount":last-first,"a":av,"b":bv,
            "uid":metrics(aw,bw),"kind":kind,"matchedGroup":group})
    if records:
        dest=Path(os.environ["TEMP"])/"multi-activity-anonymous.json"
        with dest.open("w",encoding="utf-8") as f:json.dump(records,f,separators=(",",":"))

def transition_reference(histories, subjects, cutoff):
    """Unlabeled shared-network reference; fixed nonoverlapping 90d periods.
    Counts are within the sampled survivors, never global prevalence or
    independent pairs. A 2-date window supplies candidates; matching still
    requires an actual <=24h one-to-one same-direction observation.
    """
    for i in range(7,-1,-1):
        when=cutoff-i*90*DAY
        groups=collections.defaultdict(set)
        windows=collections.defaultdict(set)
        profiles={}
        for n in subjects:
            w=uid_window(histories.get(n,()),when)
            if not w[1]:continue
            profiles[n]=w
            for u in w[1]:groups[u].add(n)
            for tr,times in w[3].items():
                for t in times:
                    day=t//DAY
                    for end in (day,day+1):windows[tr,end].add(n)
        stats=collections.Counter(fresh_nations=len(profiles),
            nations_with_changes=sum(bool(w[3]) for w in profiles.values()),
            shared_fresh_networks=sum(len(g)>=2 for g in groups.values()),
            multi_nation_change_windows=sum(len(g)>=2 for g in windows.values()),
            change_windows_with_three_or_more=sum(len(g)>=3 for g in windows.values()),
            largest_sample_change_window=max(map(len,windows.values()),default=0))
        candidates=set()
        for members in windows.values():
            if len(members)<2:continue
            if len(members)>128:
                stats["oversize_windows_skipped"]+=1
                continue
            for pair in itertools.combinations(sorted(members),2):
                candidates.add(pair)
                if len(candidates)>=50_000:break
            if len(candidates)>=50_000:
                stats["pair_budget_reached"]=1
                break
        for a,b in candidates:
            x,y=profiles[a][3],profiles[b][3]
            days=set()
            support=[]
            for tr in x.keys()&y.keys():
                matched=matched_dates(x[tr],y[tr])
                days.update(matched)
                support.extend(len(windows[tr,d]) for d in matched)
            if not days:continue
            stats["near_directed_change_pairs"]+=1
            if max(support)>=3:stats["matched_pairs_with_other_sample_nations"]+=1
            if len(days)>=2:
                stats["recurrent_pairs"]+=1
                if max(support)>=3:stats["recurrent_pairs_with_other_sample_nations"]+=1
        out(reference_period=[date(when-90*DAY),date(when)],sample_uid_change_reference=stats)

def main():
    root = Path(sys.argv[1])
    nations = open_ro(root, "nations.db")
    uids = open_ro(root, "locutus.db")
    try:
        ban_cols = columns(nations, "banned_nations")
        if not {"nation_id","reason","date","days_left"} <= ban_cols:
            out(bans="missing expected columns")
            return
        live_nations=None
        if "--current-bans" in sys.argv:
            if "--current-uid" not in sys.argv or not ({"--network-cohort","--transition-reference"}&set(sys.argv)):
                raise RuntimeError("Current bans require an explicit current UID cohort/reference")
            live_nations=Path(sys.argv[sys.argv.index("--current-uid")+1]).parent/"nations.db"
            try:
                bans=read_current_bans(live_nations)
            except (sqlite3.Error, RuntimeError, OSError) as e:
                out(current_ban_read="stopped; no partial dataset used",reason=str(e))
                return
            if "--report-cohort" in sys.argv:
                # Keep both snapshots' observed reasons; the current one-row
                # cache can overwrite an older reason. Deduplicate records.
                old=list(nations.execute("SELECT nation_id,reason,date,days_left FROM banned_nations"))
                combined={(n,r,t):(n,r,t,remaining) for n,r,t,remaining in old+bans}
                bans=list(combined.values())
                out(ban_history_sources="old snapshot + current cache",distinct_cached_ban_records=len(bans))
        else:
            bans=list(nations.execute("SELECT nation_id,reason,date,days_left FROM banned_nations"))
        groups = collections.Counter()
        direct_dates = []
        linked = []
        explicit = []
        union = set()
        direct_multi = set()
        multi_with_links = 0
        link_counts = collections.Counter()
        for nid, reason, when, _ in bans:
            reason = reason or ""
            inferred = LINK_PREFIX.match(reason)
            labels = [label for label,rx in LABELS.items() if rx.search(reason)]
            if inferred:
                groups["inferred linked"] += 1
                linked.append(nid)
                continue
            groups["direct"] += 1
            if when: direct_dates.append(when)
            for label in labels: groups["direct "+label] += 1
            if "multi account" in labels or "multi" in labels:
                explicit.append((nid, when))
                direct_multi.add(nid)
                targets = set(map(int,NATION_LINK.findall(reason))) - {nid}
                multi_with_links += bool(targets)
                link_counts[len(targets)] += 1
                union.update(targets)
        out(ban_rows=len(bans), ban_categories=groups,
            direct_span=[date(min(direct_dates)),date(max(direct_dates))] if direct_dates else [],
            direct_multi_keyword_rows=len(explicit), multi_with_other_nation_links=multi_with_links,
            direct_multi_link_count_histogram=dict(sorted(link_counts.items())),
            distinct_linked_target_count=len(union), linked_target_is_direct_multi=len(union&direct_multi))
        if "--current-uid" in sys.argv:
            cutoff=max(direct_dates)+1
            rng=random.Random(521)
            pairs,excluded=pair_cases(bans)
            all_pairs=len(pairs)
            if "--transition-reference" in sys.argv:
                controls=sample_comparators(nations,excluded,rng,limit=2500)
                floor=cutoff-810*DAY
                try:
                    histories=read_current_uid(sys.argv[sys.argv.index("--current-uid")+1],cutoff,controls,floor)
                except (sqlite3.Error, RuntimeError, OSError) as e:
                    out(current_uid_read="stopped; no partial dataset used",reason=str(e))
                    return
                transition_reference(histories,controls,cutoff)
                return
            if "--network-cohort" in sys.argv:
                report_cohort="--report-cohort" in sys.argv
                if report_cohort and "--current-bans" not in sys.argv:
                    raise RuntimeError("Report cohort requires current ban exclusions")
                # Preserve complete 90d fresh windows inside the established
                # ~900d cache horizon. Earliest boundary history may be missing.
                horizon=cutoff-(810 if report_cohort else 550)*DAY
                families=[(t,links) for t,links in linked_families(pairs) if t>=horizon]
                if not families:
                    out(recent_link_families=0)
                    return
                subjects={n for _,links in families for pair in links for n in pair}
                path=sys.argv[sys.argv.index("--current-uid")+1]
                report_edges=None
                if report_cohort:
                    survivors=sample_comparators(nations,excluded,rng,limit=20_000)
                    try:
                        controls,report_edges=read_report_candidates(path,families,survivors,rng)
                    except (sqlite3.Error, RuntimeError, OSError) as e:
                        out(current_report_candidate_read="stopped; no partial dataset used",reason=str(e))
                        return
                    floor=max(cutoff-900*DAY,min(t for t,_ in families)-180*DAY)
                else:
                    controls=sample_comparators(nations,excluded,rng,limit=2500)
                    floor=min(t for t,_ in families)-180*DAY
                out(recent_link_families=len(families),recent_family_pairs=sum(len(links) for _,links in families),
                    case_subjects=len(subjects),unlabeled_sample_subjects=len(controls),first_family_cutoff=date(min(t for t,_ in families)))
                try:
                    histories=read_current_uid(path,cutoff,subjects|controls,floor)
                except (sqlite3.Error, RuntimeError, OSError) as e:
                    out(current_uid_read="stopped; no partial dataset used",reason=str(e))
                    return
                conditioned_study(nations,histories,families,controls,floor,cutoff,rng,live_nations,report_edges)
                return
            # Most recent 18 months, deterministic sample of 160 dyads,
            # no assumption that pre-2025 UID records remain cached.
            eligible=[(pair,t) for pair,t in pairs.items() if t>=cutoff-550*DAY]
            eligible.sort()
            pairs=dict(rng.sample(eligible,min(160,len(eligible))))
            if not pairs:
                out(recent_link_cases=0)
                return
            floor=min(pairs.values())-180*DAY
            # Exclude historically linked targets even if absent in bans table.
            subjects={n for pair in pairs for n in pair}
            controls=sample_comparators(nations,excluded,rng,limit=350)
            out(all_explicit_link_case_pairs=all_pairs,recent_eligible_case_pairs=len(eligible),sampled_case_pairs=len(pairs),case_subjects=len(subjects),unlabeled_sample_subjects=len(controls))
            try:
                histories=read_current_uid(sys.argv[sys.argv.index("--current-uid")+1],cutoff,subjects|controls,floor)
            except (sqlite3.Error, RuntimeError, OSError) as e:
                out(current_uid_read="stopped; no partial dataset used",reason=str(e))
                return
            coverage(histories, [(nid,when) for nid,when in explicit if nid in subjects])
            measure(histories,pairs,controls,rng)
            shared_uid_controls(histories,pairs,controls,rng)
            build_activity_comparisons(nations,histories,pairs,controls,floor,cutoff,rng)
            return
        uid_cols = columns(uids, "UUIDS")
        if not {"nation_id","uuid","date"} <= uid_cols:
            out(uid_table="missing expected columns")
            return
        count, num_nations, num_uids, lo, hi = uids.execute(
            "SELECT count(*),count(DISTINCT nation_id),count(DISTINCT uuid),min(date),max(date) FROM UUIDS").fetchone()
        out(uid_rows=count,uid_nations=num_nations,distinct_uid_values=num_uids,uid_span=[date(lo),date(hi)])
        # Compare coverage before the case date; no raw IDs printed.
        rows = {nid:[] for nid,when in explicit if when}
        for nid,when in explicit:
            if not when: continue
            rows[nid] = [t for (t,) in uids.execute("SELECT date FROM UUIDS WHERE nation_id=? AND date<? ORDER BY date",(nid,when))]
        out(direct_multi_with_preban_uid=sum(bool(ts) for ts in rows.values()),
            direct_multi_with_preban_two_uid_observations=sum(len(ts)>=2 for ts in rows.values()),
            direct_multi_case_dates=len(rows))
    finally:
        uids.close()
        nations.close()
if __name__ == "__main__":
    main()
