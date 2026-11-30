import calendar
import csv
import io
from datetime import date as Date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse

from ..db import get_db
from ..security import any_user, operator
from ..services.attendance import STATUS_RANK
from ..utils import audit, now, today

router = APIRouter(prefix="/api")

SHORT = {"present": "P", "late": "L", "half_day": "H", "absent": "A", "leave": "LV", "unscheduled": "P"}


async def _people(group_id: str = ""):
    db = get_db()
    groups = {str(g["_id"]): g["name"] async for g in db.groups.find({}, {"name": 1})}
    q = {"active": True}
    if group_id:
        q["group_id"] = group_id
    people = [p async for p in db.people.find(q).sort([("group_id", 1), ("name", 1)])]
    return people, groups


def _best(records):
    best = {}
    for r in records:
        key = (r["person_id"], r["date"])
        if key not in best or STATUS_RANK.get(r["status"], 0) > STATUS_RANK.get(best[key]["status"], 0):
            best[key] = r
    return best


async def daily_data(date: str = "", group_id: str = ""):
    d = date or today()
    people, groups = await _people(group_id)
    best = _best([r async for r in get_db().attendance.find({"date": d})])
    rows = []
    for p in people:
        r = best.get((str(p["_id"]), d))
        rows.append({"person_id": str(p["_id"]), "code": p["code"], "name": p["name"],
                     "group_name": groups.get(p.get("group_id") or "", "-"),
                     "status": r["status"] if r else "not_marked",
                     "check_in_at": r.get("check_in_at") if r else None,
                     "check_out_at": r.get("check_out_at") if r else None,
                     "method": r.get("method") if r else None})
    return {"date": d, "rows": rows}


async def monthly_data(month: str = "", group_id: str = ""):
    m = month or now().strftime("%Y-%m")
    try:
        y, mo = [int(x) for x in m.split("-")]
    except Exception:
        raise HTTPException(400, "month must be YYYY-MM")
    ndays = calendar.monthrange(y, mo)[1]
    days = [f"{y:04d}-{mo:02d}-{d:02d}" for d in range(1, ndays + 1)]
    people, groups = await _people(group_id)
    best = _best([r async for r in get_db().attendance.find({"date": {"$gte": days[0], "$lte": days[-1]}})])
    rows = []
    for p in people:
        pid = str(p["_id"])
        cells, cnt = {}, {"present": 0, "late": 0, "absent": 0, "half_day": 0, "leave": 0}
        for d in days:
            r = best.get((pid, d))
            if not r:
                cells[d] = ""
                continue
            st = "present" if r["status"] == "unscheduled" else r["status"]
            cnt[st] = cnt.get(st, 0) + 1
            cells[d] = SHORT.get(r["status"], "")
        marked = sum(cnt.values())
        attended = cnt["present"] + cnt["late"] + 0.5 * cnt["half_day"]
        pct = round(100 * attended / (marked - cnt["leave"]), 1) if marked - cnt["leave"] > 0 else 0.0
        rows.append({"person_id": pid, "code": p["code"], "name": p["name"],
                     "group_name": groups.get(p.get("group_id") or "", "-"), **cnt, "percent": pct, "days": cells})
    return {"month": m, "days": days, "rows": rows}


def _range(frm: str, to: str):
    t = to or today()
    f = frm or (Date.fromisoformat(t) - timedelta(days=30)).isoformat()
    return f, t


async def status_list(status: list[str], frm: str, to: str, group_id: str):
    f, t = _range(frm, to)
    people, groups = await _people(group_id)
    pmap = {str(p["_id"]): p for p in people}
    rows = []
    async for r in get_db().attendance.find({"date": {"$gte": f, "$lte": t}, "status": {"$in": status}}).sort("date", -1):
        p = pmap.get(r["person_id"])
        if not p:
            continue
        rows.append({"date": r["date"], "code": p["code"], "name": p["name"],
                     "group_name": groups.get(p.get("group_id") or "", "-"), "check_in_at": r.get("check_in_at"),
                     "status": r["status"]})
    return {"from": f, "to": t, "rows": rows}


@router.get("/reports/daily")
async def daily(date: str = "", group_id: str = "", user=Depends(any_user)):
    return await daily_data(date, group_id)


@router.get("/reports/monthly")
async def monthly(month: str = "", group_id: str = "", user=Depends(any_user)):
    return await monthly_data(month, group_id)


@router.get("/reports/late")
async def late(frm: str = Query("", alias="from"), to: str = "", group_id: str = "", user=Depends(any_user)):
    return await status_list(["late", "half_day"], frm, to, group_id)


@router.get("/reports/absent")
async def absent(frm: str = Query("", alias="from"), to: str = "", group_id: str = "", user=Depends(any_user)):
    return await status_list(["absent"], frm, to, group_id)


@router.get("/reports/corrections")
async def corrections(frm: str = Query("", alias="from"), to: str = "", user=Depends(any_user)):
    db = get_db()
    q = {}
    if frm or to:
        f, t = _range(frm, to)
        q["at"] = {"$gte": f, "$lte": t + "T23:59:59"}
    names = {str(p["_id"]): p["name"] async for p in db.people.find({}, {"name": 1})}
    rows = [{"at": c["at"], "person_name": names.get(c.get("person_id"), "-"), "old_value": c.get("old_value"),
             "new_value": c.get("new_value"), "reason": c.get("reason"), "by_user": c.get("by_user")}
            async for c in db.corrections.find(q).sort("at", -1).limit(1000)]
    return {"rows": rows}


# ------------------------------------------------------------------ export

def _hhmm(s):
    return s[11:16] if s and len(s) >= 16 else ""


async def _table(report: str, p: dict):
    if report == "daily":
        d = await daily_data(p.get("date", ""), p.get("group_id", ""))
        head = ["ID", "Name", "Group", "Status", "Check-in", "Check-out", "Method"]
        body = [[r["code"], r["name"], r["group_name"], r["status"].replace("_", " ").title(), _hhmm(r["check_in_at"]),
                 _hhmm(r["check_out_at"]), r["method"] or ""] for r in d["rows"]]
        return f"Daily register â€” {d['date']}", head, body
    if report == "monthly":
        d = await monthly_data(p.get("month", ""), p.get("group_id", ""))
        head = ["ID", "Name", "Group"] + [x[-2:] for x in d["days"]] + ["P", "L", "A", "%"]
        body = [[r["code"], r["name"], r["group_name"]] + [r["days"][x] for x in d["days"]] +
                [r["present"], r["late"], r["absent"], r["percent"]] for r in d["rows"]]
        return f"Monthly summary â€” {d['month']}", head, body
    if report in ("late", "absent"):
        d = await status_list(["late", "half_day"] if report == "late" else ["absent"], p.get("from", ""), p.get("to", ""),
                              p.get("group_id", ""))
        head = ["Date", "ID", "Name", "Group"] + (["Check-in"] if report == "late" else [])
        body = [[r["date"], r["code"], r["name"], r["group_name"]] + ([_hhmm(r["check_in_at"])] if report == "late" else [])
                for r in d["rows"]]
        return f"{report.title()} list â€” {d['from']} to {d['to']}", head, body
    raise HTTPException(400, "Unknown report")


@router.get("/export")
async def export(report: str, format: str = "xlsx", date: str = "", month: str = "", group_id: str = "",
                 frm: str = Query("", alias="from"), to: str = "", user=Depends(operator)):
    params = {"date": date, "month": month, "group_id": group_id, "from": frm, "to": to}
    title, head, body = await _table(report, params)
    org = await get_db().org.find_one({}) or {"name": "FaceAttend"}
    stamp = now().strftime("%Y%m%d-%H%M")
    fname = f"faceattend-{report}-{stamp}.{format}"
    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow([org["name"]]); w.writerow([title]); w.writerow(head); w.writerows(body)
        data, mime = buf.getvalue().encode("utf-8-sig"), "text/csv"
    elif format == "xlsx":
        data, mime = _xlsx(org["name"], title, head, body), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    elif format == "pdf":
        data, mime = _pdf(org["name"], title, head, body, landscape_mode=(report == "monthly")), "application/pdf"
    else:
        raise HTTPException(400, "format must be xlsx, csv or pdf")
    await audit(user, "export", "report", report, f"{format} {params}")
    return StreamingResponse(io.BytesIO(data), media_type=mime,
                             headers={"Content-Disposition": f'attachment; filename="{fname}"'})


def _xlsx(org, title, head, body) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    wb = Workbook()
    ws = wb.active
    ws.title = "Report"
    ws.append([org]); ws["A1"].font = Font(bold=True, size=14)
    ws.append([title]); ws["A2"].font = Font(italic=True)
    ws.append([])
    ws.append(head)
    fill = PatternFill("solid", fgColor="4F46E5")
    for c in ws[4]:
        c.font = Font(bold=True, color="FFFFFF"); c.fill = fill; c.alignment = Alignment(horizontal="center")
    colors = {"A": "FECACA", "L": "FDE68A", "P": "BBF7D0", "H": "FED7AA", "LV": "BFDBFE"}
    for row in body:
        ws.append(row)
        for c in ws[ws.max_row]:
            if isinstance(c.value, str) and c.value in colors:
                c.fill = PatternFill("solid", fgColor=colors[c.value]); c.alignment = Alignment(horizontal="center")
    for i, h in enumerate(head, start=1):
        width = max([len(str(h))] + [len(str(r[i - 1])) for r in body[:500]]) + 2
        ws.column_dimensions[ws.cell(4, i).column_letter].width = min(max(width, 4), 40)
    ws.freeze_panes = "A5"
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _pdf(org, title, head, body, landscape_mode=False) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buf = io.BytesIO()
    size = landscape(A4) if landscape_mode else A4
    doc = SimpleDocTemplate(buf, pagesize=size, leftMargin=20, rightMargin=20, topMargin=24, bottomMargin=24)
    ss = getSampleStyleSheet()
    fs = 6 if len(head) > 20 else 9
    t = Table([head] + [[str(c) for c in r] for r in body], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#4F46E5")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), fs), ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#CBD5E1")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F1F5F9")]),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    story = [Paragraph(org, ss["Title"]), Paragraph(title, ss["Heading3"]),
             Paragraph(f"Generated {now().strftime('%d-%m-%Y %H:%M')}", ss["Normal"]), Spacer(1, 10), t]
    doc.build(story)
    return buf.getvalue()
