from datetime import date, timedelta
from typing import Any, Dict, List, Set

PHASES: Dict[str, str] = {p.lower(): p for p in ("Base", "Build", "Peak", "Taper")}


def parse_plan_text(text: str) -> Dict[str, Any]:
    weeks: List[Dict[str, Any]] = []
    seen: Set[date] = set()
    for number, raw in enumerate(text.splitlines(), start=1):
        line: str = raw.strip()
        if not line or line.startswith(("#", "```")):
            continue
        line = line.removeprefix("|").removesuffix("|")
        parts: List[str] = [part.strip() for part in line.split("|", 4)]
        if len(parts) < 4:
            raise ValueError(f"Line {number}: expected date | phase | hours | TSS | focus")
        try:
            day: date = date.fromisoformat(parts[0])
        except ValueError:
            raise ValueError(f"Line {number}: '{parts[0]}' is not a date (YYYY-MM-DD)")
        phase: str = PHASES.get(parts[1].lower(), "")
        if not phase:
            raise ValueError(f"Line {number}: phase must be Base, Build, Peak or Taper")
        try:
            hours: float = float(parts[2].lower().removesuffix("h").replace(",", "."))
            tss: float = float(parts[3].replace(",", "."))
        except ValueError:
            raise ValueError(f"Line {number}: hours and TSS must be numbers")
        if not (0 <= hours <= 60 and 0 <= tss <= 3000):
            raise ValueError(f"Line {number}: hours must be 0-60 and TSS 0-3000")
        monday: date = day - timedelta(days=day.weekday())
        if monday in seen:
            raise ValueError(f"Line {number}: the week of {monday.isoformat()} is listed twice")
        seen.add(monday)
        weeks.append({
            "week_start": monday.isoformat(),
            "phase": phase,
            "target_hours": hours,
            "target_tss": round(tss),
            "description": parts[4] if len(parts) > 4 else "",
        })
    if not weeks:
        raise ValueError("The plan is empty")

    phases: List[Dict[str, Any]] = []
    for index, week in enumerate(sorted(weeks, key=lambda w: w["week_start"]), start=1):
        week["week_number"] = index
        if not phases or phases[-1]["name"] != week["phase"]:
            phases.append({"name": week["phase"], "weeks": []})
        phases[-1]["weeks"].append(week)
    return {"phases": phases}
