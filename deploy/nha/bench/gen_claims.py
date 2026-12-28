"""Made-up PM-JAY-like claims, same columns and quirks as "Sample Data for SDE.xlsx".

    python3 gen_claims.py <rows> <out.csv> [processes]

Seeded per block of 100,000 rows, so the output is the same whatever the process count."""
import multiprocessing as mp, os, random, shutil, string, sys, datetime as dt
from itertools import accumulate
import geo

BLOCK = 100_000
HEAD = "S NO,date of claim,State,District,PMJAY ID,Household ID,age,gender,claim verification status,procedure package code,clinical specialty,claim amount paid\n"
D = geo.districts(); DW = list(accumulate(w for *_, w in D))
P = geo.packages(); PW = list(accumulate(1 / (i + 1) ** 0.8 for i in range(len(P))))
random.Random(13).shuffle(P)
AGES = list(range(0, 101)); AW = list(accumulate([3 if a < 5 else 2 if a < 20 else 4 if a < 40 else 7 if a < 70 else 3 if a < 85 else 0.3 for a in AGES]))
STATUS = ["Payment Accomplished", "Claim Rejected", "Payment Pending", "Under Query"]
T0 = dt.datetime(2024, 1, 1)
AN = string.ascii_uppercase + string.digits


def block(a):
    b, n, tmp = a
    r = random.Random(1000 + b); path = f"{tmp}/{b:06d}"
    ds, ps, ages, sts = r.choices(D, cum_weights=DW, k=n), r.choices(P, cum_weights=PW, k=n), r.choices(AGES, cum_weights=AW, k=n), r.choices(STATUS, weights=[94, 3, 2, 1], k=n)
    with open(path, "w") as f:
        for i in range(n):
            st, di, _ = ds[i]; code, sp, amt = ps[i]
            if r.random() < 0.15:                       # two packages on one claim
                c2, s2, a2 = P[r.randrange(len(P))]; code, sp, amt = f"{code}|{c2}", f"{sp}|{s2}", amt + a2
            when = T0 + dt.timedelta(seconds=r.randrange(63_000_000), microseconds=r.randrange(1000) * 1000 if r.random() < 0.3 else 0)
            # A person claims about 1.5 times: ids come from a pool smaller than the table.
            person = r.randrange(int(TOTAL.value / 1.5) + 1); pr = random.Random(person)
            pid = "P" + "".join(pr.choices(AN, k=8)); hh = f"{pr.randrange(1, 38):02d}{''.join(pr.choices(AN, k=3))}{pr.randrange(10**13):013d}"
            f.write(f"{b*BLOCK+i+1},{when},{st},{di},{pid},{hh},{ages[i]},{'F' if r.random() < .48 else 'M' if r.random() < .998 else 'O'},{sts[i]},{code},{sp},{amt}\n")
    return path


def init(t):
    global TOTAL
    TOTAL = t


if __name__ == "__main__":
    n, out = int(sys.argv[1]), sys.argv[2]; procs = int(sys.argv[3]) if len(sys.argv) > 3 else os.cpu_count()
    tmp = out + ".parts"; os.makedirs(tmp)
    jobs = [(b, min(BLOCK, n - b * BLOCK), tmp) for b in range(-(-n // BLOCK))]
    with mp.Pool(procs, init, (mp.Value("q", n, lock=False),)) as pool, open(out, "wb") as o:
        o.write(HEAD.encode())
        for p in pool.imap(block, jobs):
            with open(p, "rb") as f:
                shutil.copyfileobj(f, o, 1 << 22)
            os.remove(p)
    os.rmdir(tmp)
