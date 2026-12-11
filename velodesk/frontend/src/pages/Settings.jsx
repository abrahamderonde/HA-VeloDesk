import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'

const DOCS_URL = 'https://github.com/abrahamderonde/HA-VeloDesk/blob/main/velodesk/DOCS.md'
const BLOCK_TITLE = { fontSize: 16, margin: '8px 0 12px' }

function GarminImportCard() {
  const [status, setStatus] = useState(null)
  const [msg, setMsg] = useState(null)
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    fetch('/trainiq/garmin/status').then(r => r.json()).then(setStatus).catch(() => {})
  }, [])

  const doImport = async (endpoint, label) => {
    setImporting(true)
    setMsg(`${label} started…`)
    try {
      const res = await fetch(`/trainiq/garmin/${endpoint}`, { method: 'POST' })
      const d = await res.json()
      setMsg(d.status || 'Started — check logs for progress')
    } catch { setMsg('Request failed') }
    setImporting(false)
  }

  const authenticated = status?.authenticated

  return (
    <div>
      {/* Status */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <span style={{
          width: 8, height: 8, borderRadius: '50%',
          background: authenticated ? '#22c55e' : '#ef4444',
          display: 'inline-block', flexShrink: 0
        }} />
        <span style={{ fontSize: 14 }}>
          {authenticated
            ? <>Tokens found — <span style={{ color: 'var(--muted)' }}>{status.files?.join(', ')}</span></>
            : 'No tokens found'}
        </span>
      </div>

      {!authenticated && (
        <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14, lineHeight: 1.7,
                      background: 'var(--surface2)', borderRadius: 6, padding: '10px 12px' }}>
          Run <code>example.py</code> from python-garminconnect on your PC, then copy the token file to HA:<br/>
          <code style={{ color: 'var(--accent)', overflowWrap: 'anywhere' }}>
            scp ~/.garminconnect/garmin_tokens.json root@homeassistant.local:/config/strava_training/garmin_tokens/
          </code>
        </div>
      )}

      {/* Import buttons */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <button
          className="btn btn-primary btn-sm"
          onClick={() => doImport('import-recent', 'Recent import')}
          disabled={!authenticated || importing}
        >
          Sync last 14 days
        </button>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => doImport('import-history?days=365', 'Full history')}
          disabled={!authenticated || importing}
        >
          Import full year
        </button>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => doImport('import-history?days=1825', '5-year history')}
          disabled={!authenticated || importing}
        >
          Import 5 years
        </button>
      </div>

      {msg && (
        <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>{msg}</div>
      )}

      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10, lineHeight: 1.6 }}>
        Activities sync nightly at 1:00 AM automatically. Manual import runs in the background — large imports may take a few minutes.
      </div>
    </div>
  )
}


const REPAIR_ACTIONS = [
  ['/trainiq/garmin/backfill-latlng', '🗺️ Backfill GPS', 'Fetch GPS tracks for imported rides, needed for the NL Challenge'],
  ['/trainiq/garmin/backfill-streams?days=365', '📈 Backfill ride streams', 'Fetch HR, cadence, altitude and distance streams, needed for ride analysis'],
  ['/trainiq/garmin/backfill-missing-power?days=30', '⚡ Recover missing power', 'Re-check recent rides without power data'],
  ['/trainiq/garmin/recalculate-tss', '🔄 Recalculate TSS', 'Use Normalized Power and the FTP in effect on each activity date'],
  ['/trainiq/analytics/recalculate', '📊 Recalculate PMC and power curve', 'Rebuild fitness, fatigue, form, power curve and CP'],
  ['/trainiq/gemeenten/scan-all', '📍 Re-scan municipalities', 'Check all rides with GPS again'],
  ['/trainiq/workout-library/dedupe', '🧹 Remove duplicate library workouts', 'Merge identical workouts in the library'],
]

const ENDPOINTS = [
  ['/trainiq/debug/tss-detail?days=30', 'TSS per activity with warnings'],
  ['/trainiq/debug/tss-stats', 'TSS sources'],
  ['/trainiq/debug/power-stats', 'Power data coverage'],
  ['/trainiq/debug/latlng-stats', 'GPS data coverage'],
  ['/trainiq/debug/cp-fit-detail', 'Data behind the CP estimate'],
  ['/trainiq/debug/workout-library-matrix', 'Library workouts side by side'],
  ['/trainiq/debug/garmin-tokens', 'Garmin token files'],
  ['/trainiq/debug/reconcile-synthetic', 'Preview of synthetic rides that duplicate a real ride'],
]

const MANUAL_ENDPOINTS = [
  ['/trainiq/debug/day-activities?date=YYYY-MM-DD', 'All activities on one day'],
  ['/trainiq/debug/workout-library-raw/{library_id}', 'Raw Garmin data of a library workout'],
  ['/trainiq/debug/stream-test?activity_id={id}', 'Fetch the streams of one activity'],
  ['/trainiq/debug/reconcile-synthetic?apply=true', 'Deletes the synthetic duplicates in the preview'],
  ['/trainiq/garmin/cleanup-power-streams', 'Changes data: removes unusable power streams and recalculates'],
]

function RepairCard() {
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  const run = async (url, label) => {
    setBusy(true)
    setMsg(`${label} started…`)
    try {
      const res = await fetch(url, { method: 'POST' })
      if (!res.ok) throw new Error()
      const d = await res.json()
      setMsg(d.duplicates_removed !== undefined
        ? `Removed ${d.duplicates_removed} duplicate(s)`
        : `${label} started — check the logs for progress`)
    } catch { setMsg(`${label} failed`) }
    setBusy(false)
  }

  return (
    <div className="card">
      <div className="card-title">Repair actions</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {REPAIR_ACTIONS.map(([url, label, help]) => (
          <button key={url} className="btn btn-ghost btn-sm" title={help} disabled={busy} onClick={() => run(url, label)}>
            {label}
          </button>
        ))}
      </div>
      {msg && <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 10 }}>{msg}</div>}
    </div>
  )
}

function EndpointsCard() {
  const row = { padding: '6px 0', borderTop: '1px solid var(--border)', overflowWrap: 'anywhere' }
  return (
    <div className="card">
      <div className="card-title">Endpoints without a screen</div>
      <div style={{ fontSize: 13 }}>
        {ENDPOINTS.map(([url, help]) => (
          <div key={url} style={row}>
            <a href={url} target="_blank" rel="noreferrer" style={{ color: 'var(--accent-text)' }}><code>{url}</code></a>
            <div style={{ color: 'var(--muted)' }}>{help}</div>
          </div>
        ))}
        {MANUAL_ENDPOINTS.map(([url, help]) => (
          <div key={url} style={row}>
            <code>{url}</code>
            <div style={{ color: 'var(--muted)' }}>{help}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function DuplicateFinderCard() {
  const [dupes, setDupes] = useState(null)
  const [loading, setLoading] = useState(false)
  const [resolving, setResolving] = useState(null)

  const scan = async () => {
    setLoading(true)
    const res = await fetch('/trainiq/debug/find-duplicates')
    const d = await res.json()
    setDupes(d)
    setLoading(false)
  }

  const resolve = async (keepId, deleteId) => {
    setResolving(deleteId)
    await fetch(`/trainiq/debug/resolve-duplicate/${keepId}/${deleteId}`, { method: 'DELETE' })
    setResolving(null)
    scan() // refresh list
  }

  return (
    <div className="card">
      <div className="card-title">Find Duplicate Activities</div>
      <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.7, marginBottom: 14 }}>
        <p>If a ride exists twice (for example a manual entry next to its Garmin import), its TSS is counted twice in the PMC,
           causing days to show inflated (often ~2×) training load.</p>
        <p style={{ marginTop: 8 }}>This scans for same-day activities with near-identical duration — a strong signal of the same ride imported twice.</p>
      </div>
      <button className="btn btn-ghost btn-sm" onClick={scan} disabled={loading}>
        {loading ? 'Scanning…' : '🔍 Scan for duplicates'}
      </button>

      {dupes && (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 10 }}>
            Found {dupes.duplicate_pairs_found} potential duplicate pair{dupes.duplicate_pairs_found !== 1 ? 's' : ''}
          </div>
          {dupes.duplicates.map((d, i) => (
            <div key={i} style={{ background: 'var(--surface2)', borderRadius: 8, padding: '12px 14px', marginBottom: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--accent)', marginBottom: 8, fontWeight: 600 }}>
                {d.date} · combined TSS shown in PMC: {d.combined_tss}
              </div>
              {[d.activity_1, d.activity_2].map((act, idx) => (
                <div key={act.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '6px 0', borderTop: idx === 1 ? '1px solid var(--border)' : 'none' }}>
                  <div style={{ fontSize: 13 }}>
                    <span style={{ color: act.source === 'garmin' ? '#3b82f6' : 'var(--muted)', fontWeight: 600, marginRight: 6 }}>
                      {act.source === 'garmin' ? '⌚ Garmin' : 'Other'}
                    </span>
                    {act.name} — {act.elapsed_min}min, TSS {act.tss?.toFixed(0) ?? '—'}
                  </div>
                  <button
                    onClick={() => resolve(idx === 0 ? d.activity_2.id : d.activity_1.id, act.id)}
                    disabled={resolving === act.id}
                    style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
                             borderRadius: 4, padding: '3px 10px', fontSize: 11, color: '#ef4444', cursor: 'pointer' }}>
                    {resolving === act.id ? 'Deleting…' : 'Delete this one'}
                  </button>
                </div>
              ))}
            </div>
          ))}
          {dupes.duplicate_pairs_found === 0 && (
            <div style={{ color: 'var(--muted)', fontSize: 13 }}>No duplicates found.</div>
          )}
        </div>
      )}
    </div>
  )
}

export default function Settings() {
  const [config, setConfig] = useState(null)
  const [ftpData, setFtpData] = useState(null)
  const [ftpInput, setFtpInput] = useState('')
  const [ftpSaving, setFtpSaving] = useState(false)
  const [ftpMsg, setFtpMsg] = useState(null)
  const [step, setStep] = useState('')
  const [stepMsg, setStepMsg] = useState(null)

  useEffect(() => {
    fetch('/trainiq/ftp-review/settings').then(r => r.json()).then(d => setStep(String(d.step))).catch(() => {})
  }, [])

  const saveStep = async () => {
    const res = await fetch('/trainiq/ftp-review/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ step: parseInt(step, 10) }),
    })
    setStepMsg(res.ok ? 'Saved ✓' : 'Enter a value between 0 and 20W')
    setTimeout(() => setStepMsg(null), 3000)
  }

  useEffect(() => {
    fetch('/trainiq/settings').then(r => r.json()).then(setConfig).catch(() => {})
    fetch('/trainiq/analytics/ftp').then(r => r.json()).then(d => {
      setFtpData(d)
      if (d?.ftp) setFtpInput(String(Math.round(d.ftp)))
    }).catch(() => {})
  }, [])

  const saveFtp = async () => {
    const val = parseFloat(ftpInput)
    if (!val || val < 50 || val > 600) { setFtpMsg('Enter a value between 50 and 600W'); return }
    setFtpSaving(true)
    try {
      const res = await fetch('/trainiq/goals/ftp', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ftp: val }),
      })
      if (!res.ok) {
        const body = await res.text()
        throw new Error(`Save failed: ${res.status} ${body.slice(0, 150)}`)
      }
      setFtpMsg('FTP saved ✓')
      setTimeout(() => setFtpMsg(null), 3000)

      // Refresh display data — failure here doesn't mean the save failed,
      // just that we couldn't immediately re-fetch to confirm
      try {
        const fresh = await fetch('/trainiq/analytics/ftp').then(r => r.json())
        setFtpData(fresh)
        setFtpInput(String(Math.round(fresh.ftp)))
      } catch (e) {
        console.warn('FTP saved but refresh failed:', e)
      }
    } catch (e) {
      setFtpMsg(e.message)
    }
    setFtpSaving(false)
  }

  const copyCpToFtp = async () => {
    const res = await fetch('/trainiq/analytics/accept-cp-as-ftp', { method: 'POST' })
    const d = await res.json()
    setFtpInput(String(d.new_ftp))
    setFtpMsg(`FTP updated to ${d.new_ftp}W ✓`)
    setTimeout(() => setFtpMsg(null), 3000)
  }

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Settings</h1>
        <p className="page-subtitle">Connections and configuration</p>
      </div>

      <h2 style={BLOCK_TITLE}>Settings</h2>
      <div className="section-grid">
        {/* Garmin Activity Import */}
        <div className="card">
          <div className="card-title">Garmin Activity Import</div>
          <GarminImportCard />
        </div>

        {/* Current Config Values */}
        <div className="card">
          <div className="card-title">Current Configuration</div>
          {config ? (
            <div style={{ fontSize: 13, lineHeight: 2 }}>
              {[
                ['Athlete weight', `${config.athlete_weight_kg} kg`],
                ['Initial FTP', `${config.ftp_initial} W`],
                ['Garmin', config.garmin_configured ? '✓ Configured' : '— Not configured', config.garmin_configured ? 'var(--accent2)' : 'var(--muted)'],
                ['AI Planning', config.anthropic_configured ? '✓ Configured' : '— Not configured', config.anthropic_configured ? 'var(--accent2)' : 'var(--muted)'],
              ].map(([label, value, color], i, arr) => (
                <div key={label} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: i < arr.length - 1 ? '1px solid var(--border)' : 'none', paddingBottom: 6, marginBottom: 6 }}>
                  <span style={{ color: 'var(--muted)' }}>{label}</span>
                  <strong style={{ color: color || 'var(--text)' }}>{value}</strong>
                </div>
              ))}
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>
                Change via <strong>Settings → Apps → VeloDesk → Configuration</strong> in HA.
              </div>
            </div>
          ) : (
            <div style={{ color: 'var(--muted)', fontSize: 13 }}>Loading...</div>
          )}
        </div>

        {/* CP vs FTP */}
        <div className="card">
          <div className="card-title">Critical Power vs FTP</div>

          {/* Two columns: CP (auto) | FTP (manual) */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
            <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: '14px 16px' }}>
              <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>CP — Auto calculated</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--accent)' }}>
                {ftpData?.cp ? `${Math.round(ftpData.cp)}W` : '—'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                {ftpData?.estimation_method === 'single_effort'
                  ? "From best recent effort · updated nightly"
                  : "3-param CP model (multi-point) · updated nightly"}
              </div>
              {ftpData?.estimation_method && (
                <div style={{ fontSize: 11, marginTop: 2,
                  color: ftpData.estimation_method === 'single_effort' ? '#22c55e' : 'var(--muted)' }}>
                  {ftpData.estimation_method === 'single_effort'
                    ? '✓ Single-effort method'
                    : 'Multi-point fit (no single 3-30min effort available)'}
                </div>
              )}
              {ftpData?.r_squared && (
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  R² = {ftpData.r_squared.toFixed(3)}
                  {ftpData.estimated_at && ` · ${new Date(ftpData.estimated_at).toLocaleDateString()}`}
                </div>
              )}
              {!ftpData?.r_squared && ftpData?.estimated_at && (
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  {new Date(ftpData.estimated_at).toLocaleDateString()}
                </div>
              )}
              {ftpData?.w_prime && (
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
                  W' = {(ftpData.w_prime / 1000).toFixed(1)} kJ
                </div>
              )}
            </div>

            <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: '14px 16px' }}>
              <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>FTP — Manual input</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--text)' }}>
                {ftpData?.ftp ? `${Math.round(ftpData.ftp)}W` : config?.ftp_initial ? `${config.ftp_initial}W` : '—'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                Used for TSS, zones, workout targets
              </div>
              {ftpData?.ftp && ftpData?.cp && (
                <div style={{ fontSize: 12, marginTop: 6, color: Math.abs(ftpData.ftp - ftpData.cp) > 5 ? '#f97316' : 'var(--muted)' }}>
                  {Math.round(ftpData.ftp - ftpData.cp) > 0 ? '+' : ''}{Math.round(ftpData.ftp - ftpData.cp)}W vs CP
                </div>
              )}
            </div>
          </div>

          {/* Manual FTP input */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
            <input
              type="number"
              value={ftpInput}
              onChange={e => setFtpInput(e.target.value)}
              placeholder="Enter FTP (W)"
              style={{
                background: 'var(--surface2)', border: '1px solid var(--border)',
                borderRadius: 6, padding: '7px 12px', color: 'var(--text)',
                fontSize: 14, width: 140,
              }}
            />
            <button className="btn btn-primary btn-sm" onClick={saveFtp} disabled={ftpSaving}>
              {ftpSaving ? 'Saving…' : 'Set FTP'}
            </button>
            {ftpData?.cp && (
              <button className="btn btn-ghost btn-sm" onClick={copyCpToFtp}
                title="Copy current CP value to FTP">
                Copy CP → FTP
              </button>
            )}
            {ftpMsg && <span style={{ fontSize: 13, color: ftpMsg.includes('✓') ? '#22c55e' : '#f97316' }}>{ftpMsg}</span>}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12, fontSize: 13 }}>
            <label htmlFor="ftp-step" style={{ color: 'var(--muted)' }}>FTP step after threshold rides (W)</label>
            <input
              id="ftp-step"
              type="number"
              min="0"
              max="20"
              value={step}
              onChange={e => setStep(e.target.value)}
              style={{
                background: 'var(--surface2)', border: '1px solid var(--border)',
                borderRadius: 6, padding: '7px 12px', color: 'var(--text)',
                fontSize: 14, width: 80,
              }}
            />
            <button className="btn btn-ghost btn-sm" onClick={saveStep}>Save step</button>
            {stepMsg && <span style={{ color: stepMsg.includes('✓') ? '#22c55e' : '#f97316' }}>{stepMsg}</span>}
            <div style={{ width: '100%', fontSize: 12, color: 'var(--muted)' }}>0 turns the question off.</div>
          </div>

        </div>
      </div>

      <h2 style={BLOCK_TITLE}>Documentation</h2>
      <div className="section-grid">
        <div className="card">
          <div className="card-title">CP and FTP</div>
          <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.7 }}>
            <strong>CP</strong> uses Morton's 3-parameter critical power model (1996). When you have one good
            maximal effort of 3-30 minutes in the last 60 days, CP is solved directly from that single effort,
            which is much more reliable if you don't regularly do repeated max-effort tests of varying duration.
            It falls back to fitting all 3 parameters across multiple
            durations only when no single qualifying effort is available.<br/>
            <strong>FTP</strong> is your manual input and is used for all TSS calculations, power zones, and workout targets. You stay in control of when it changes — use "Copy CP → FTP" when you agree with the model's estimate.<br/>
            Setting FTP here (or accepting CP) records it as effective from <strong>today</strong>. Historical TSS is calculated using whichever FTP was in effect on each activity's date — <strong>add or backdate FTP entries in the Calendar page</strong> if you know your FTP changed on a specific past date.
          </div>
        </div>

        {/* TSS */}
        <div className="card">
          <div className="card-title">TSS Calculation</div>
          <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.7 }}>
            <p><strong>Power meter:</strong> TSS = (t × NP × IF) / FTP × 100</p>
            <p style={{ marginTop: 8 }}><strong>HR only:</strong> HR-TSS using LTHR estimate</p>
            <p style={{ marginTop: 8 }}><strong>No data:</strong> Estimated from activity type and duration</p>
          </div>
        </div>
        <div className="card">
          <div className="card-title">Full documentation</div>
          <a href={DOCS_URL} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">Open the docs on GitHub</a>
        </div>
      </div>

      <h2 style={BLOCK_TITLE}>Repair &amp; debug</h2>
      <div className="section-grid">
        <RepairCard />
        <div className="card">
          <div className="card-title">Historical Commute Generator</div>
          <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.7, marginBottom: 12 }}>
            One-off database repair: backfills synthetic commutes to improve CTL accuracy.
          </div>
          <Link to="/commutes" className="btn btn-ghost btn-sm">Open commute generator</Link>
        </div>
        <DuplicateFinderCard />
        <EndpointsCard />
      </div>

    </div>
  )
}
