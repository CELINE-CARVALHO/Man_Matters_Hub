# Usage: python seed.py man_matters_review_dataset.xlsx your-login@email.com > seed.sql
import datetime
import sys

from openpyxl import load_workbook

if len(sys.argv) != 3:
    print(
        "Usage: python seed.py man_matters_review_dataset.xlsx "
        "your-login@email.com",
        file=sys.stderr,
    )
    sys.exit(2)

path, email = sys.argv[1], sys.argv[2]

try:
    workbook = load_workbook(path, read_only=True)
except (OSError, ValueError) as exc:
    print(f"Could not open workbook '{path}': {exc}", file=sys.stderr)
    sys.exit(1)

if "Dataset" not in workbook.sheetnames:
    print("Workbook does not contain a 'Dataset' sheet", file=sys.stderr)
    sys.exit(1)

sheet = workbook["Dataset"]
iterator = sheet.iter_rows(values_only=True)
try:
    next(iterator)
except StopIteration:
    print("The 'Dataset' sheet is empty", file=sys.stderr)
    sys.exit(1)

rows = list(iterator)
today = datetime.date.today().isoformat()
q = lambda s: "'" + str(s).replace("'", "''") + "'"
clean = lambda v: "" if (v is None or str(v).startswith("Not reported")) else str(v).strip()

vals = []
for r in rows:
    if not r[0]:
        continue
    values = list(r[:10])
    values.extend([""] * (10 - len(values)))
    rid, prod, mot, liked, dis, diff, exp, inc, src, lvl = [clean(c) for c in values]
    p = prod.lower()
    cat = "Beard Care" if ("beard" in p and "hair" not in p) else "Haircare"
    obs = f"Source: {src}. Evidence level: {lvl}. Paraphrased from public reviews/complaints; imported {today}."
    if lvl.lower().startswith("inferred"):
        obs += " Inferred from Q&A or a pattern across sources; validate before treating as a finding."
    vals.append("(uid,%s,%s,ARRAY[%s],%s,%s,%s,%s,%s,%s,%s,'%s','draft',false,false)" % (
        q(rid), q(cat), q(prod), q(mot), q(liked), q(dis), q(diff), q(exp), q(inc), q(obs), today))

print(f"""do $seed$
declare uid uuid;
begin
  select id into uid from auth.users where email = {q(email)};
  if uid is null then raise exception 'No Supabase user with that email'; end if;
  insert into public.interviews (user_id, research_id, category, products_used, purchase_motivation, liked, disliked, difficulties, expectations, incidents, observations, interview_date, status, consent_feedback, consent_identity)
  values
  {(","+chr(10)+"  ").join(vals)}
  on conflict (user_id, research_id) do nothing;
  insert into public.participants (interview_id, user_id)
  select id, uid from public.interviews where user_id = uid and research_id like 'MM-%'
  on conflict do nothing;
end $seed$;""")