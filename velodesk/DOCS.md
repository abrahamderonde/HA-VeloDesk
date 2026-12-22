# VeloDesk — Setup & Configuration

Complete setup instructions for the VeloDesk Home Assistant app.

---

## 1. Add the Repository

1. In Home Assistant go to **Settings → Apps → App Store**
2. Click the three-dot menu → **Repositories**
3. Add: `https://github.com/abrahamderonde/HA-VeloDesk`
4. Find **VeloDesk - Cycling Training Platform** and click **Install**

---

## 2. Configure Garmin Connect

VeloDesk imports activities from Garmin Connect and pushes workouts to it using the `python-garminconnect` library. Generate the token file on your PC (run `example.py` from python-garminconnect) and copy `garmin_tokens.json` to `/config/strava_training/garmin_tokens/`. Email and password are only used as a fallback when no valid tokens are found.

---

## 3. Configure the Anthropic API (AI workout planning)

1. Sign up at [console.anthropic.com](https://console.anthropic.com)
2. Go to **API Keys** → **Create Key**
3. Copy the key — it starts with `sk-ant-`

> Claude is used only for workout generation and training goal summaries.  
> All training science (PMC, power curve, FTP, TSS) runs locally as deterministic algorithms.  
> Typical cost: ~€0.50/month.

---

## 4. App Configuration

In the app **Configuration** tab in Home Assistant, fill in:

```yaml
garmin_email: "you@example.com"
garmin_password: "your_garmin_password"
anthropic_api_key: "sk-ant-..."
athlete_weight_kg: 70
ftp_initial: 250
threshold_hr: 178
```

| Field | Description |
|---|---|
| `garmin_email` | Your Garmin Connect login email |
| `garmin_password` | Your Garmin Connect password |
| `anthropic_api_key` | From console.anthropic.com |
| `athlete_weight_kg` | Used for W/kg calculations |
| `ftp_initial` | Starting FTP (watts) before auto-estimation kicks in |
| `threshold_hr` | Threshold heart rate, only used for heart-rate TSS while there are too few rides with power |

---

## 5. TSS Calculation

For every imported activity VeloDesk uses the first available source:

1. **Power** – Normalized Power from the TCX power stream, only if at least 50% of the samples are above 0 W
2. **Heart rate** – used when power is missing or unusable (e.g. a power meter failure). IF is predicted from average heart rate with a linear fit on your own rides with power (NP / FTP on the ride date), separately for rides under and over 3 hours. With fewer than 8 suitable rides, `threshold_hr` is used instead (resting heart rate 50)
3. **Estimate** – based on sport type and duration, when neither is available

**Manual correction:** in the Calendar, **Edit TSS** sets TSS or IF for a ride. **Automatic** returns it to the calculated value. **Set RPE** is available for every ride without power. Manual and RPE values are kept by *Recalculate TSS* and power backfill.

Keeping your FTP up to date makes the heart rate estimate more accurate.

**Planned workouts and real rides:** marking a planned workout as done links the Garmin ride of that day (similar duration, not a commute) and uses its TSS; typed TSS and duration are ignored in that case. Without a matching ride a synthetic activity is created, which is replaced once the real ride is synced. Synthetic commutes are replaced when a ride labelled as commute exists on that day.

To clean up older double entries, open `/trainiq/debug/reconcile-synthetic` for a preview and `/trainiq/debug/reconcile-synthetic?apply=true` to apply it.

---

## 6. Start and Import Garmin Activities

1. Click **Start** on the app
2. Open **VeloDesk** in the HA sidebar
3. Go to **Settings** and check that Garmin tokens are found
4. Click **Import full year** or **Import 5 years**, then **Backfill GPS** under **Repair & debug**

Activities also sync automatically every night at 01:00.

---

## 7. Workout Library

VeloDesk periodically syncs all cycling workouts from your Garmin workout templates into a local library, labeling each as **Join** (name contains "join"), **VeloDesk** (previously exported by this app), or **Overig**. Use the **Bibliotheek** page to browse, re-label, rate, or delete entries, or trigger a manual sync. Rated/labeled workouts can be picked directly on the Planning page, and are used as few-shot examples for AI workout generation (VeloDesk-labeled workouts are always excluded to avoid the AI learning from its own output).

Each workout also gets a type based on the time spent in power zones. The first matching rule wins:

| Type | Rule |
|---|---|
| VO2max | at least 5 min in Z5 or higher |
| Threshold | at least 10 min in Z4 |
| Tempo | at least 15 min in Z3 and Z4 combined |
| Recovery | shorter than 50 min and at least 70% in Z1 |
| Endurance | at least 70% in Z1 and Z2 |
| Unclassified | no power targets, or none of the above |

Every sync recalculates the type, except for types you changed manually.

Sync runs nightly at 3:00 AM; deleted Garmin workouts are never auto-removed from the library, only manually via the Bibliotheek page. Manually deleted entries are remembered, so later syncs don't re-import them. The list is sorted by last added, so new workouts appear on top and are easy to rate.

**Settings → Repair & debug → Remove duplicate library workouts** merges two kinds of copies. Workouts with an identical interval structure (names ignored) keep the older entry. Copies with the same name and structure but with all power targets scaled to a different FTP keep the most recently created Garmin workout. Stars, manual labels and use counts are carried over, the kept entry moves to the top of the list, and the removed Garmin workout IDs are remembered so later syncs don't re-import them.

---

## 8. Municipality Map (Gemeenten)

The gemeente map loads Dutch municipal boundaries from [PDOK](https://www.pdok.nl) (Dutch government open geodata) the first time you open that page. This download is cached locally — it only happens once.

Municipalities are detected after each sync. To check all rides again, use **Settings → Repair & debug → Re-scan municipalities**.

---

## 9. Power Curve Durability

The Power page can filter the power curve to the part of each ride after 1000 or 2000 kJ of accumulated work, showing how much power you can still produce when fatigued. These curves are calculated nightly (or via **Settings → Repair & debug**) from the stored power streams of the last 60 days. CP/FTP estimation and the ideal curve always use the fresh (0 kJ) curve.

---

## 10. Ride Analysis

Click **Ride analysis** on an activity in the Calendar, or click an activity on the Dashboard, to open the detail view.

**Quick stats** (Calendar and Dashboard): duration, TSS, kJ, Variability Index (NP / average power) and aerobic decoupling (EF hour 1 vs EF hour 2). Decoupling is only shown for rides of 2 hours or more moving time, otherwise `N/A`. 🟢 < 1.5% · 🟡 1.5–3.0% · 🔴 > 3.0%.

**Detail view:**
- Pacing: VI, IF (NP / FTP in effect on the ride date) and kJ per power zone
- Durability: decoupling drift per hour and hourly EF trend (first 10 minutes and pauses are excluded)
- W' balance: Skiba differential model, using the latest CP and W' estimate
- Intervals: efforts of 3+ minutes above 90% FTP; if there are none, efforts of 3+ minutes above 76% FTP (tempo)
- Climbs: gradient above 3% and more than 10 m elevation gain, with VAM and average W/kg

**Existing rides:** streams are stored on import from now on. For rides imported earlier, go to **Settings → Repair & debug → Backfill ride streams**. Rides without a power meter, indoor/trainer rides and manual activities have no streams and show no analysis.

---

## 11. MCP Server (read-only)

The add-on exposes a read-only [Model Context Protocol](https://modelcontextprotocol.io) server on the same port as the dashboard, so no extra port or configuration is needed:

```
http://<home-assistant-ip>:8088/mcp
```

It is only reachable from your own network (port `8088`) and has **no authentication**. Do not forward the port to the internet.

**Claude Code**
```bash
claude mcp add --transport http velodesk http://homeassistant.local:8088/mcp
```

**Claude Desktop** (`claude_desktop_config.json`, requires Node.js)
```json
{
  "mcpServers": {
    "velodesk": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "http://homeassistant.local:8088/mcp", "--allow-http"]
    }
  }
}
```

| Tool | Returns |
|------|---------|
| `get_pmc` | Daily CTL / ATL / TSB / TSS for the last N days |
| `get_pmc_forecast` | Projected CTL / ATL / TSB based on planned workouts |
| `get_ftp`, `get_ftp_history`, `get_power_zones` | CP/FTP estimate, FTP changes, power zones |
| `get_power_curve` | Best power per duration, optionally after 1000/2000 kJ of work |
| `get_weight_history` | Body weight entries |
| `get_activities` | Search activities with TSS, NP, IF and quick stats. Filters: date range, name, distance (km), duration (min), TSS, elevation (m), indoor/outdoor, sport type; sort by date, distance, duration, TSS or elevation (paged, max 50) |
| `get_activity_streams` | Power, heart rate, cadence, altitude and distance over time for one activity, averaged into at most 600 points; pass `start_s`/`end_s` to zoom in on an interval |
| `get_activity_analysis` | Pacing, intervals, durability and W' balance for one activity |
| `get_distance_by_year` | Weekly cumulative distance per year |
| `get_planned_workouts` | Planned workouts with intervals in watts |
| `get_ftp_test_due` | Whether an FTP test is due |
| `get_goals` | Training goals |
| `get_eddington` | Eddington number and progress |
| `get_visited_gemeenten` | Visited municipalities and stats |
| `get_workout_library` | Garmin workout library, filterable |

All tools are read-only: nothing can be generated, changed, deleted or exported to Garmin through MCP.

---

## 12. FTP Check

After a planned threshold or sweetspot ride, VeloDesk asks how hard the blocks felt and may propose a small FTP change. Nothing changes until you accept it.

**When it asks**
- The planned workout has blocks of 8 minutes or longer at 88–105% FTP, at least 20 minutes in total
- A synced, non-commute ride with power exists on the planned date, at most 3 days old
- At most once per 14 days, and not for rides older than your latest FTP change

**What it compares:** each planned block is matched to the best power effort of the same length in the ride.

| Proposal | Conditions |
|---|---|
| Up | All blocks at least 98% of the low target, RPE 7 or lower, heart rate drift within the blocks under 5% (skipped without heart rate) |
| Down | A block below 95% of the low target or RPE 9–10, without heat, poor sleep or illness, and TSB above −20 |
| No change | Everything else |

Set the step size (default 3 W, 0 turns it off) under **Settings → Critical Power vs FTP**. An accepted change is stored as a dated FTP entry. Workouts already sent to Garmin keep their old watts until exported again.

---

## 13. Training Plan

**Coach notes** are saved per goal and passed to **Generate Plan**, for example last year's result, how the build-up went and what to change. They take priority over the generic planning rules.

**Edit plan** opens the whole plan as text, one week per line:

```
2027-01-04 | Base  | 8   | 420 | Endurance, one cadence session
2027-01-11 | Build | 9.5 | 500 | First threshold block
```

The columns are week date, phase (`Base`, `Build`, `Peak`, `Taper`), hours, TSS and focus. Any date is moved to the Monday of its week, and lines starting with `#` are skipped. Saving does not use AI. **Generate Plan** replaces the plan, including manual edits.

The weekly planner uses the phase, hours, TSS and focus of the matching week.

---

## Troubleshooting

**Port already in use**  
Change the port in the app configuration. The default is `8088`.

**Garmin import or export fails**  
Garmin occasionally changes their unofficial API and rate-limits logins (HTTP 429). Use the token setup below.

**FTP shows initial value, not estimated**  
FTP auto-estimation requires at least 6 power data points across different durations from the last 60 days. Make sure you have rides with a power meter imported.

**Gemeente map is empty**  
GPS tracks need to be stored during import. If you imported activities before the latlng stream was being fetched, go to **Settings** and trigger a re-import, or run the re-scan manually.

---

## Garmin Token Setup (if automatic login fails)

Generate the token on your PC with python-garminconnect (`example.py`), then copy the token file to Home Assistant:

```bash
scp ~/.garminconnect/garmin_tokens.json root@homeassistant.local:/config/strava_training/garmin_tokens/
```

The Settings page shows whether tokens were found.
