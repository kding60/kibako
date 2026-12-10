# Transcript audit: which agent-text files each run actually opened (Read/Grep/Glob/Bash/Skill), vs merely present.
import json,re,sys,glob,os,collections
SP=os.path.dirname(os.path.abspath(__file__))
PAT={"CLAUDE.md":r"(^|/)CLAUDE\.md","AGENTS.md":r"apps/web/AGENTS\.md|(^|/)AGENTS\.md","DESIGN.md":r"DESIGN\.md",
     "architecture.md":r"docs/architecture\.md","README.md":r"(^|/)README\.md","docs/other":r"docs/(development|deploying|mcp-setup|public-demo)\.md",
     "next-docs":r"next/dist/docs"}
for n in range(10): PAT[f"spec0{n}"]=rf"docs/specs/0{n}-|specs/0{n}"
PAT["specs/(dir)"]=r"docs/specs/?(\s|$|\*|\")"
PAT["skill:impeccable"]=r"impeccable"; PAT["skill:web-design-guidelines"]=r"web-design-guidelines"
out={}
for f in sorted(glob.glob(f"{SP}/runs/*.jsonl")):
    rid=os.path.basename(f)[:-6]; hits=collections.Counter(); tools=collections.Counter(); usage={}; turns=0
    for line in open(f):
        try: ev=json.loads(line)
        except: continue
        if ev.get("type")=="result": usage={k:ev.get(k) for k in ("total_cost_usd","num_turns","duration_ms","is_error")}
        if ev.get("type")!="assistant": continue
        for c in ev["message"].get("content",[]):
            if c.get("type")!="tool_use": continue
            tools[c["name"]]+=1; s=json.dumps(c.get("input",{}))
            for k,p in PAT.items():
                if re.search(p,s): hits[k]+=1
    out[rid]={"opened":dict(hits),"tools":dict(tools),**usage}
json.dump(out,open(f"{SP}/grading/audit.json","w"),indent=1)
for r,v in out.items(): print(r, v.get("total_cost_usd"), v.get("num_turns"), v["opened"])
