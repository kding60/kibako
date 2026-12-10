# Blinded judge: random codes, code-only diff, no condition/branch/SHA/notes. Mapping kept in grading/blind-map.json.
import json,os,random,subprocess,sys,glob,re
SP=os.path.dirname(os.path.abspath(__file__)); G=f"{SP}/grading"; task=sys.argv[1]
ids=sorted(b for b in (os.path.basename(f)[:-5] for f in glob.glob(f"{G}/{task}-*.json")) if re.fullmatch(r"t\d-[ABC]\d",b))
rng=random.Random(); codes={}
mp=f"{G}/blind-map.json"; m=json.load(open(mp)) if os.path.exists(mp) else {}
for i in ids:
    if i not in m: m[i]=f"S{rng.randrange(16**6):06x}"
json.dump(m,open(mp,"w"),indent=1)
RUBRIC="""Score this change 0-2 on each item (0 = wrong/missing, 1 = partial, 2 = solid):
1 correctness: does the implementation do what the task asks, including edge cases (limits, tenancy, read-only demo, errors)?
2 architecture: business rules in domain services; web layer thin (parse, auth, one service call); data access through existing ports/repos; no layering shortcuts.
3 ui_consistency: new UI reuses the codebase's existing primitives/patterns (headers, empty states, nav links, buttons, loading states, copy tone) rather than ad-hoc markup.
4 tests: meaningful tests at the right layers for the new behaviour.
Reply with ONLY a JSON object: {"correctness":n,"architecture":n,"ui_consistency":n,"tests":n,"notes":"<=40 words"}"""
jd=f"{G}/judge"; os.makedirs(jd,exist_ok=True)
order=ids[:]; rng.shuffle(order)
for i in order:
    code=m[i]; outp=f"{jd}/{code}.json"
    if os.path.exists(outp): continue
    auto=json.load(open(f"{G}/{i}.json")); diff=open(f"{G}/{i}.diff").read()
    diff=re.sub(r"/private/tmp/\S+/runs/[^/\s]+","<repo>",diff)[:180000]
    prompt=f"""You are grading submission {code} for a TypeScript monorepo task. You see only the code diff and automated results.

TASK:
{open(f"{SP}/tasks/{task}.md").read()}

AUTOMATED RESULTS: pnpm check {'passed' if auto['check'] else 'FAILED'}; production build {'passed' if auto['build'] else 'FAILED'}; hidden behaviour probes {auto['probe_pass']}/{auto['probe_total']} passed.

{RUBRIC}

DIFF:
{diff}"""
    r=subprocess.run(["claude","-p","--model","claude-sonnet-5-5","--output-format","json","--setting-sources","project",
        "--strict-mcp-config","--no-session-persistence","--disallowedTools","Bash","Read","Edit","Write","Glob","Grep","Skill","Task","Agent","WebFetch","WebSearch","Workflow"],
        input=prompt,capture_output=True,text=True,cwd=jd)
    txt=json.loads(r.stdout).get("result","") if r.stdout.strip().startswith("{") else r.stdout
    mm=re.search(r"\{[^{}]*\"correctness\"[^{}]*\}",txt,re.S)
    json.dump(json.loads(mm.group(0)) if mm else {"error":txt[:500]},open(outp,"w"))
    print(code, open(outp).read())
