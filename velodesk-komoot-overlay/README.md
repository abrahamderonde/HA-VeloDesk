# VeloDesk NL Challenge Overlay (Chrome extension)

Draws your VeloDesk "Long Term NL Challenge" result on top of the Komoot map and checks the gemeenten crossed by the route you are planning, so you can see whether you missed a new gemeente nearby.

## Install

Works in Google Chrome and Microsoft Edge (both Chromium-based, same package).

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge) and enable **Developer mode**.
2. Click **Load unpacked** and select this folder.
3. Click the extension icon and fill in:
   - **VeloDesk URL**: the direct add-on URL, e.g. `http://homeassistant.local:8088`
   - **API prefix**: `/trainiq` (default)
4. Click **Save & test** and accept the host permission prompt.
5. Open the Komoot planner or a tour page. A panel in the bottom-left shows your progress and route result.

## Colours

| Colour | Meaning |
|---|---|
| Orange | New gemeente on the route |
| Blue | Already visited gemeente on the route |
| Yellow | Not visited, close to the route (within the configured radius) |
| Green | Visited |
| Grey | Not visited |

Gemeenten on or near the route get a thicker outline and a stronger fill. Gemeente names are shown from zoom level 9.

## Options

- **Show**: visited, not yet visited, or both (route and close-by gemeenten are always shown)
- **Fill opacity** and **Boundary thickness**
- **Close-by radius**: 1 to 5 km, or off
- **Show gemeente names**
- **Overlay enabled**

## How it works

- `background.js` fetches `/gemeenten/boundaries` (cached 7 days) and `/gemeenten/visited` from the add-on. Fetching happens in the service worker, so an `http://` add-on URL works from the `https://` Komoot page.
- `content.js` relays the data to `page.js`, which runs in the page context.
- `page.js` locates the Mapbox/MapLibre map instance used by Komoot and adds a GeoJSON source with fill, outline and label layers. Layers are re-added automatically when Komoot switches map style.
- Route detection: `page.js` watches Komoot JSON responses (fetch and XHR) for route coordinates and falls back to scanning GeoJSON sources on the map. The route is sampled every 100 m and tested against the gemeente polygons locally. Close-by gemeenten are found by probing 8 directions around the route at the configured radius.

## Troubleshooting

- Panel says `No route detected yet`: open the browser console and look for `[VeloDesk] route` lines. If none appear, Komoot delivers the route in a format the detector does not recognise.
- Panel says `Map instance not found`: Komoot's internal map handle could not be located; check the console for `[VeloDesk]` messages.
- HTTP error in the panel: verify the URL is reachable from the browser and port 8088 is exposed by the add-on.
- Changed gemeente data not appearing: change a setting or reload the Komoot tab; boundaries are cached, visited data is fetched on each page load.
