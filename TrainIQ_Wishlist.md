# TrainIQ — Enhancement Wishlist

---

## 1. FTP update 

**Effort:** high
**Status:** Pending

Idea: tweak FTP based on RPE of threshold trainingen. 
Give popup after such ride with longer threshold blocks. 
Ask for RPE (for hard blocks only)
2. Combineer het gevoel met harde ritdata
Alleen op gevoel bijsturen kan vertekenen door een slechte dag of een hoge hartslag door warmte. In VeloDesk kun je het gevoel koppelen aan simpele checks uit de rit zelf:
Doel vs. gerealiseerd vermogen in de threshold/sweetspot-intervallen (bijv. gemiddeld wattage in het blok ten opzichte van het doelwattage).
Hartslagdrift / decoupage tijdens het blok (loopt de hartslag bij gelijk vermogen op het einde sterk op terwijl de RPE hoog was?).
Herstel / TSB / vorm of recente belasting, zodat een zware dag door opgebouwde vermoeidheid niet meteen tot een lagere FTP leidt.
Give proposal to user to update FTP
+3 tot +5 W (voorstel): Meerdere threshold/sweetspot-blokken volledig afgemaakt op of boven doel, RPE laag/passend, geen voortijdige inzinking én normale hartslagrespons.   0 W (voorstel): Blokken goed uitgevoerd en gevoel klopt bij de verwachte belasting.-3 tot -5 W (voorstel): Blokken niet gehaald, voortijdig afgebroken of structureel te zwaar ervaren zonder duidelijke incidentele oorzaak (zoals extreem slecht slapen of hitte).

Dont give this popup every ride. Maybe once per 14days. 
Only on ride with effective 20min threshold
put setting in settings page for FTP-step (3 or 5 watts (or other)). 

---

## 2. General cleanup / small enhancements

**Effort:** low
**Status:** Pending

- Cleanup all strava buttons / strava references / strava settings (as no strava import exists anymore)
- cleanup all repair / check buttons. Perhaps move them to a debug page, which can be accessed from settings.
- Hide historical commute generator from side bar. This can be moved to debug page. This is only an initial repair for the database.

per page:
Dashboard: 
- below PMC graph. remove plan labels. The don't add information
- Form: Label at bottom of Form box should be 'Traing Stress Balance' Full of TSB. Same as CTL and ATL.
  
NL Challenge:
- default color for covered municipalities to green (house style)
- for planned routes (new) use orange. For planned municipalities already visited use highlight color (same as highligh per year).

Browser plugin:
- Use same colors as NL Challenge page
Eddington
- tooltip for longest rides (name of ride and date).
- limit list of longest to 20 rides)
- add most recent days, similar to longest
  
Stats
- exclude tick boxes now reset selected years. It shouldn't
- horizontal axis
  
Bibliotheek
- fully in English, as rest of app
  
Commutes
- hide from side bar. Can be accessed from settings
  
Settings:
- Redesign needed. 
- i see three things: Regular settings, documentation/explaination, repair/debug-settings
- Maybe make three blocks, with the repair/debug things at the bottom.
- Also include a link to the docs at github
- at repair/debug part, also include a list of endpoints without UI.
- Commutes also goes in repair/debug part
  

---

## 2. Power curve

**Effort:** medium
**Status:** Pending

User adjustable periods on top of default 60days. 


---

## 3. Equipment / Gear Tracking

**Effort:** high
**Status:** Pending

Track bikes and components, log distance/hours per item, get alerts when service intervals are due.

**Requirements:**
- List of bikes synced from Strava gear (already in API response)
- Per-bike total distance and hours (auto-calculated from activities)
- Manual component log per bike:
  - Chain (replace every ~2,000–3,000 km)
  - Tyres front/rear
  - Bar tape
  - Brake pads
  - Cassette
  - Custom components
- Each component: install date, install distance/odometer, replacement interval (km or months)
- Dashboard alert when a component is approaching or past its service interval
- Activity → bike assignment (from Strava `gear_id`)

**Notes:**
- New DB table needed: `equipment` and `equipment_service_log`
- Strava `gear_id` is already stored on `Activity`

---

## Other (not so concrete) ideas

- Power plan generation (inspired on best bike split)

---

*Last updated: June 2026*
