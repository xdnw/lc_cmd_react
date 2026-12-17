"""Offline census of dated nation snapshots and subsequent recorded bans.
Invoked by the existing guarded multi-calibration wrapper. Aggregate output only.
No cached identities, reason text, or profiles leave process memory.
"""
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from itertools import combinations
from pathlib import Path
import csv
import re
import random
import sqlite3
import sys

from multiCalibration import LABELS, LINK_PREFIX, NATION_LINK, open_ro, out, read_current_uid

RARE = 32  # existing Multi Checker uncommon-choice discovery threshold
METRICS = ("one_rare_map_peer", "one_rare_cosmetic_peer", "one_rare_choice_same_creation_day", "joint_choice_peer", "joint_choice_prior_ban",
           "two_rare_choices_peer", "three_plus_rare_choice_group",
           "two_rare_choices_same_creation_day", "default_profile",
           "same_day_parallel_progress", "parallel_progress_default_profile",
           "prior_ban_one_rare_choice", "prior_ban_two_rare_choices",
           "prior_ban_two_choices_history_only", "prior_ban_two_choices_and_live_peer", "prior_ban_two_choices_and_progress")

@dataclass
class Nation:
    created: date
    alliance: int
    cities: int
    won: int
    lost: int
    vm: bool | None
    profile: tuple

def parse_date(text):
    return date.fromisoformat(text[:10])

def positive_int(value):
    return int(value or 0)

def read_snapshot(path):
    before = path.stat()
    if path.is_symlink() or getattr(before, "st_file_attributes", 0) & 0x400:
        raise ValueError("Snapshot reparse point")
    rows = {}
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        required = {"nation_id", "date_created", "alliance_id", "cities", "wars_won", "wars_lost",
                    "continent", "latitude", "longitude", "flag_url", "portrait_url", "currency",
                    "leader_title", "nation_title"}
        if not required <= set(reader.fieldnames or ()):
            raise ValueError("Missing required snapshot columns")
        for r in reader:
            nid = int(r["nation_id"])
            if nid in rows:
                raise ValueError("Duplicate nation in snapshot")
            try:
                created = parse_date(r["date_created"])
            except (ValueError, TypeError):
                continue
            try:
                lat, lon = float(r["latitude"]), float(r["longitude"])
                land = (r["continent"], round(lat*100), round(lon*100)) if abs(lat)<=90 and abs(lon)<=180 and r["continent"] else None
            except (ValueError, TypeError, OverflowError):
                land = None
            flag = r["flag_url"] or None
            portrait = r["portrait_url"] or ""
            currency = (r["currency"] or "").strip().lower() or None
            titles = (r["leader_title"], r["nation_title"]) if r["leader_title"] and r["nation_title"] else None
            vm = bool(positive_int(r["vm_turns"])) if r.get("vm_turns") not in (None,"") else None
            rows[nid] = Nation(created, positive_int(r["alliance_id"]), positive_int(r["cities"]),
                               positive_int(r["wars_won"]), positive_int(r["wars_lost"]), vm,
                               (land, flag, portrait, currency, titles))
    after = path.stat()
    if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
        raise ValueError("Snapshot changed during read")
    return rows

def choices(rows):
    counts = Counter((i,v) for n in rows.values() for i,v in enumerate(n.profile) if v is not None)
    land_counts = defaultdict(Counter)
    for n in rows.values():
        if n.profile[0]:
            land_counts[n.profile[0][0]][n.profile[0]] += 1
    modes = {c: x.most_common(1)[0][0] for c,x in land_counts.items()
             if len(x)==1 or x.most_common(2)[0][1]>x.most_common(2)[1][1]}
    selected, defaults, nondefaults = {}, {}, {}
    for nid,n in rows.items():
        land,_,portrait,currency,_ = n.profile
        default_land = land is not None and modes.get(land[0]) == land
        defaults[nid] = default_land and portrait == "" and currency == "dollar"
        nondefaults[nid] = tuple((i,v) for i,v in enumerate(n.profile) if v is not None
                              and not (i==0 and (default_land or land[0] not in modes))
                              and not (i==2 and v=="") and not (i==3 and v=="dollar"))
        selected[nid] = tuple(x for x in nondefaults[nid] if counts[x]<=RARE)
    return selected, defaults, nondefaults

def feature_flags(rows, prev, rare, defaults, joint, prior_single, prior_pair, prior_joint, start):
    signatures = {n: tuple(combinations(rare[n], 2)) for n in rows}
    singles = Counter(s for ss in rare.values() for s in ss)
    single_day = Counter((rows[n].created,s) for n,ss in rare.items() for s in ss)
    joint_count = Counter(s for ss in joint.values() for s in ss)
    signature_count = Counter(s for ss in signatures.values() for s in ss)
    signature_day_count = Counter((rows[n].created,s) for n,ss in signatures.items() for s in ss)
    progression = {}
    for nid,n in rows.items():
        p=prev.get(nid)
        if not p or p.created != n.created:
            continue
        delta = n.cities-p.cities, n.won-p.won, n.lost-p.lost
        if min(delta)>=0 and any(delta):
            progression[nid] = n.created, p.cities, n.cities, delta[1], delta[2]
    progression_count = Counter(progression.values())
    default_progression = Counter(s for n,s in progression.items() if defaults[n])
    results = {}
    for nid,n in rows.items():
        pairs = signatures[nid]
        peer = any(signature_count[s]>=2 for s in pairs)
        prior_dates = [prior_pair[s] for s in pairs if s in prior_pair]
        prior = bool(prior_dates)
        history_only = prior and max(prior_dates) < start-timedelta(days=90)
        progress = nid in progression and progression_count[progression[nid]]>=2
        results[nid] = (any(s[0]==0 and singles[s]>=2 for s in rare[nid]),
                        any(s[0]!=0 and singles[s]>=2 for s in rare[nid]),
                        any(single_day[n.created,s]>=2 for s in rare[nid]),
                        any(joint_count[s]>=2 for s in joint[nid]),
                        any(s in prior_joint for s in joint[nid]),
                        peer, any(signature_count[s]>=3 for s in pairs),
                        any(signature_day_count[n.created,s]>=2 for s in pairs),
                        defaults[nid], progress,
                        nid in progression and defaults[nid] and default_progression[progression[nid]]>=2,
                        any(s in prior_single for s in rare[nid]), prior, history_only, prior and peer, prior and progress)
    return results

def ban_records(db):
    """One earliest stored direct record per nation; inferred/mentioned exclusions are dated."""
    direct, multi, linked, has_links = {}, {}, {}, set()
    for nid,reason,t,_ in db.execute("SELECT nation_id,reason,date,days_left FROM banned_nations"):
        if not t: continue
        when = datetime.fromtimestamp(t/1000, timezone.utc).date()
        reason = reason or ""
        inferred = LINK_PREFIX.match(reason)
        if inferred:
            linked[nid] = min(when,linked.get(nid,when))
            continue
        direct[nid] = min(when,direct.get(nid,when))
        if LABELS["multi account"].search(reason) or LABELS["multi"].search(reason):
            multi[nid] = min(when,multi.get(nid,when))
            for target in map(int,NATION_LINK.findall(reason)):
                if target != nid:
                    has_links.add(nid)
                    linked[target] = min(when,linked.get(target,when))
    return direct,multi,linked,has_links

def bucket(v, cuts):
    return sum(v>=c for c in cuts)

def stratum(n, checkpoint):
    return (bucket(max(0,(checkpoint-n.created).days),(8,31,91,366,1096)),
            bucket(n.cities,(4,8,16,26)), n.alliance!=0, n.vm)

def census(rows, flags, start, end, direct, multi, linked, has_links=frozenset(), uid_leads=None):
    cases = []
    control_members = defaultdict(list) if uid_leads is not None else None
    pool = defaultdict(lambda: [0]* (1+len(METRICS)))
    for nid,n in rows.items():
        if n.created>=start or direct.get(nid,date.max)<start:
            continue
        k = stratum(n,start)
        if start <= multi.get(nid,date.max) < end:
            cases.append((nid,k,flags[nid],nid not in has_links))
        elif direct.get(nid,date.max)>=end and linked.get(nid,date.max)>=end:
            x=pool[k]; x[0]+=1
            if control_members is not None:control_members[k].append(nid)
            for i,v in enumerate(flags[nid],1): x[i]+=v
    stats=Counter(cases=len(cases), unlabeled_exposures=sum(v[0] for v in pool.values()))
    observed=Counter(); expected=Counter()
    for nid,k,fs,no_links in cases:
        controls=pool.get(k)
        # No artificial fall-back: report missed matches and don't extrapolate
        # case strata with inadequate comparison population.
        if not controls or controls[0]<10:
            continue
        stats["matched_cases"]+=1
        stats["matched_cases_without_explicit_links"]+=no_links
        if control_members is not None and start>=date(2024,7,1):
            # Fixed same-risk stratum sample drawn before looking at UID cache.
            rng = random.Random(nid)
            peers=control_members[k]
            uid_leads.append((nid,start,rng.sample(peers,min(3,len(peers)))))
        for i,(m,v) in enumerate(zip(METRICS,fs),1):
            observed[m]+=int(v)
            expected[m]+=controls[i]/controls[0]
    return stats,observed,expected

def archive_dates(folder, as_of, weekly):
    dated={}
    for path in folder.glob("nations-????-??-??.csv"):
        m=re.fullmatch(r"nations-(\d{4}-\d{2}-\d{2})\.csv",path.name)
        if not m: continue
        day=date.fromisoformat(m[1])
        if day < as_of: dated[day]=path
    # First available day each month (not a future snapshot for the same month).
    checkpoints={}
    for day in sorted(dated):
        if weekly:
            y,w,_=day.isocalendar()
            checkpoints.setdefault((y,w),day)
        elif day.day<=7:
            checkpoints.setdefault((day.year,day.month), day)
    return dated,[ (day,dated[day]) for day in sorted(checkpoints.values())]

def run(root, folder, weekly, current_uid=None):
    db=open_ro(root,"nations.db")
    try: direct,multi,linked,has_links=ban_records(db)
    finally: db.close()
    if not direct:
        raise ValueError("No direct dated bans")
    watermark=max(direct.values())+timedelta(days=1)
    dated, checkpoints=archive_dates(folder,watermark,weekly)
    if len(checkpoints)<3:
        raise ValueError("Insufficient safe historical CSV coverage")
    out(weekly=weekly,snapshot_dates=len(dated), available=[min(dated).isoformat(),max(dated).isoformat()],
        checkpoints=len(checkpoints), selected_bytes=sum(p.stat().st_size for _,p in checkpoints),
        direct_multi_nations=len(multi), ban_watermark=watermark.isoformat())
    prior_single=set(); prior_pair={}; prior_joint=set(); prior_subjects=set()
    prev={}; prev_rare={}; prev_joint={}; prev_start=None
    uid_leads=[] if current_uid else None
    total=defaultdict(lambda:(Counter(),Counter(),Counter()))
    for i,(day,path) in enumerate(checkpoints):
        start=day+timedelta(days=1)
        end=checkpoints[i+1][0]+timedelta(days=1) if i+1<len(checkpoints) else watermark
        if end<=start: continue
        rows=read_snapshot(path)
        rare,defaults,nondefaults=choices(rows)
        joint_all={n:tuple(combinations(v,2)) for n,v in nondefaults.items()}
        joint_counts=Counter(s for ss in joint_all.values() for s in ss)
        joint={n:tuple(s for s in ss if joint_counts[s]<=RARE) for n,ss in joint_all.items()}
        if prev_start:
            # Older archived associations are carried indefinitely. Only values from
            # an actual snapshot strictly before that nation's direct ban qualify.
            for nid,when in multi.items():
                if prev_start<=when<start and nid in prev_rare and direct.get(nid)==when:
                    prior_subjects.add(nid)
                    prior_single.update(prev_rare[nid])
                    prior_joint.update(prev_joint[nid])
                    for sig in combinations(prev_rare[nid],2):
                        prior_pair[sig]=max(when,prior_pair.get(sig,date.min))
        results=feature_flags(rows,prev,rare,defaults,joint,prior_single,prior_pair,prior_joint,start)
        stats,obs,exp=census(rows,results,start,end,direct,multi,linked,has_links,uid_leads)
        period="2020-22" if start.year<=2022 else "2023-24" if start.year<=2024 else "2025-26"
        stats["direct_multi_records_in_period"]=sum(start<=when<end for when in multi.values())
        # If files are missing and the interval is unusually long, do not pretend
        # temporal resolution is equal; account for it in reported coverage.
        stats["intervals"]+=1
        stats["long_intervals"]+=int((end-start).days>(10 if weekly else 40))
        for key in (period,"all"):
            t,o,e=total[key];t.update(stats);o.update(obs);e.update(exp)
        prev,prev_rare,prev_joint,prev_start=rows,rare,joint,start
        if (i+1)%(52 if weekly else 12)==0:
            out(progress_checkpoint=day.isoformat(),prior_banned_subjects=len(prior_subjects),observed_cases=total["all"][0]["cases"])
    for period,(s,o,e) in total.items():
        out(period=period,counts=dict(s),matched={m:{"recorded":o[m],"expected":round(e[m],2)} for m in METRICS})
    out(prior_banned_subjects_with_preban_checkpoint=len(prior_subjects),
        prior_single_signatures=len(prior_single),prior_joint_signatures=len(prior_pair),prior_actual_joint_signatures=len(prior_joint))
    if current_uid:
        uid_association_study(current_uid,uid_leads,multi,watermark)

def uid_association_study(path, leads, multi, watermark):
    # Ban records are the offline snapshot label set; all prior direct multi
    # subjects are used as a historical reference, without pair-link selection.
    # At most 400 risk-set cases and 800 peer IDs; 3 drawn candidates/case.
    rng=random.Random(4275)
    chosen=rng.sample(leads,min(400,len(leads)))
    subjects=set(multi)
    comparison=set()
    selected=[]
    for n,day,peers in chosen:
        take=[]
        for p in peers:
            if p in comparison or len(comparison)<800:
                comparison.add(p);take.append(p)
        if take:
            selected.append((n,day,take))
    # Prior UID evidence is allowed from any retained date, not just 30/90d.
    # Existing live read guard has a zero busy timeout and 100k row cap.
    out(uid_association_eligible_cases=len(leads),sampled_cases=len(selected),
        prior_reference_subjects=len(subjects),comparison_subjects=len(comparison))
    try:
        cutoff=int(datetime.combine(watermark,datetime.min.time(),timezone.utc).timestamp()*1000)
        histories=read_current_uid(path,cutoff,subjects|comparison,0)
    except (RuntimeError, OSError, sqlite3.Error) as e:
        out(uid_association="stopped; no partial dataset",reason=str(e))
        return
    reference=defaultdict(list)
    for n,day in multi.items():
        t=int(datetime.combine(day,datetime.min.time(),timezone.utc).timestamp()*1000)
        for u in {uid for when,uid in histories.get(n,()) if when<t}:
            reference[u].append((day,n))
    def profile(n,day):
        t=int(datetime.combine(day,datetime.min.time(),timezone.utc).timestamp()*1000)
        obs=[(when,uid) for when,uid in histories.get(n,()) if when<t]
        # Same observed UID on both sides; prior ban and its observation
        # precede evaluation, no post-ban membership or inherited labels.
        peers=Counter(); last=None
        for uid in {u for _,u in obs}:
            for ban_day,peer in reference.get(uid,()):
                if peer==n or ban_day>=day: continue
                peers[peer]+=1
                last=max(ban_day,last or ban_day)
        age=(day-last).days if last else None
        return len(obs),len({u for _,u in obs}), (bool(peers),max(peers.values(),default=0)>=2,
                   age is not None and age>90, len(peers)>=2)
    stats=Counter(); cases=Counter(); controls=Counter()
    labels=("prior_shared_uid","two_uids_same_prior_ban","prior_bans_only_older_than_90d","two_prior_banned_nations")
    def coverage_bucket(p):return bucket(p[0],(1,2,6,21)),bucket(p[1],(1,2,4))
    for n,day,peers in selected:
        p=profile(n,day)
        stats["cases_with_uid"]+=bool(p[0])
        candidates=[profile(m,day) for m in peers]
        stats["cases_with_uid_peer"]+=any(c[0]>0 for c in candidates)
        matches=[c for c in candidates if p[0]>0 and coverage_bucket(c)==coverage_bucket(p)]
        if not matches:continue
        stats["matched"]+=1
        for label,a,b in zip(labels,p[2],matches[0][2]):
            cases[label]+=a; controls[label]+=b
    out(uid_prior_association_counts=stats,case={k:cases[k] for k in labels},
        comparison={k:controls[k] for k in labels},
        prior_ban_subjects_with_preban_uid=len({n for group in reference.values() for _,n in group}),
        no_global_uid_prevalence=True)

if __name__=="__main__":
    run(Path(sys.argv[1]),Path(sys.argv[2]),"--weekly" in sys.argv,
        Path(sys.argv[sys.argv.index("--current-uid")+1]) if "--current-uid" in sys.argv else None)
