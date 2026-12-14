import { useState } from 'react'

const fieldStyle = { width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface2)', color: 'var(--text)', fontSize: 13, boxSizing: 'border-box', resize: 'vertical' }
const labelStyle = { fontSize: 12, color: 'var(--muted)', marginBottom: 4 }

const planToText = (plan) => (plan?.phases || [])
  .flatMap(phase => phase.weeks)
  .map(w => [w.week_start, w.phase, w.target_hours, w.target_tss, w.description].join(' | '))
  .join('\n')

export default function GoalPlanEditor({ goal, notes, onNotesChange, onSaved }) {
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  const saveNotes = async () => {
    if (notes === (goal.coach_notes || '')) return
    const res = await fetch(`/trainiq/goals/${goal.id}/notes`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coach_notes: notes })
    })
    if (res.ok) await onSaved()
    else setError('Coach notes could not be saved')
  }

  const savePlan = async () => {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/trainiq/goals/${goal.id}/global-plan`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: draft })
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.detail || 'Plan could not be saved')
      }
      await onSaved()
      setDraft(null)
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ marginBottom: 14 }}>
      <div style={labelStyle}>Coach notes (used by Generate Plan)</div>
      <textarea rows={3} value={notes} onChange={e => onNotesChange(e.target.value)} onBlur={saveNotes}
        placeholder="e.g. Last year: 6h10, faded after 120 km. Started the build too late."
        style={fieldStyle}
      />

      {draft === null ? (
        <button className="btn btn-ghost btn-sm" style={{ marginTop: 8 }}
          onClick={() => { setError(null); setDraft(planToText(goal.global_plan)) }}>
          Edit plan
        </button>
      ) : (
        <div style={{ marginTop: 10 }}>
          <div style={labelStyle}>One week per line: date | phase (Base, Build, Peak, Taper) | hours | TSS | focus</div>
          <textarea rows={Math.min(30, Math.max(8, draft.split('\n').length + 1))} value={draft}
            onChange={e => setDraft(e.target.value)} spellCheck={false}
            placeholder="2027-01-04 | Base | 8 | 420 | Endurance, one cadence session"
            style={{ ...fieldStyle, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre', overflowX: 'auto' }}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn btn-primary btn-sm" onClick={savePlan} disabled={saving}>
              {saving ? 'Saving...' : 'Save plan'}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => { setError(null); setDraft(null) }}>Cancel</button>
          </div>
        </div>
      )}
      {error && <div style={{ fontSize: 12, color: '#ef4444', marginTop: 6 }}>{error}</div>}
    </div>
  )
}
