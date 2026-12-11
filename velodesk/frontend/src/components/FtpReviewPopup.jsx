import { useEffect, useState } from 'react'

export default function FtpReviewPopup() {
  const [review, setReview] = useState(null)
  const [rpe, setRpe] = useState(null)
  const [excuse, setExcuse] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    fetch('/trainiq/ftp-review/pending')
      .then(r => r.json())
      .then(d => setReview(d.review))
      .catch(() => {})
  }, [])

  if (!review) return null

  const post = async (path, body) => {
    setError(null)
    const res = await fetch(`/trainiq/ftp-review/${review.id}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) { setError('Saving failed, try again.'); return null }
    return res.json()
  }

  const answer = async () => {
    const result = await post('answer', { rpe, excuse })
    if (result) setReview(result)
  }

  const decide = async (accept) => {
    if (await post('decide', { accept })) setReview(null)
  }

  const asking = review.status === 'asked'

  return (
    <div className="cp-notification-toast" role="dialog" aria-label="FTP check">
      <div className="cp-toast-header">⚡ FTP check · {review.title}</div>
      <div className="cp-toast-body">
        {review.date}
        {review.blocks.map((b, i) => (
          <div key={i}>
            Block {i + 1}: {Math.round(b.seconds / 60)} min, {b.actual}W (target {b.target_low}W)
          </div>
        ))}
        {asking ? (
          <>
            <div style={{ margin: '10px 0 6px', color: 'var(--text)' }}>
              How hard were these blocks? (1 = very easy, 10 = maximal)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (
                <button key={n} onClick={() => setRpe(n)} aria-pressed={rpe === n}
                  className={rpe === n ? 'cp-btn-primary' : 'cp-btn-secondary'}
                  style={{ padding: '6px 0', borderRadius: 6, cursor: 'pointer' }}>
                  {n}
                </button>
              ))}
            </div>
            <label style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <input type="checkbox" checked={excuse} onChange={e => setExcuse(e.target.checked)} />
              Heat, poor sleep or illness played a part
            </label>
          </>
        ) : (
          <>
            <ul style={{ margin: '10px 0', paddingLeft: 18 }}>
              {review.reasons.map(r => <li key={r}>{r}</li>)}
            </ul>
            <div style={{ color: 'var(--text)' }}>
              {review.delta
                ? <>Proposal: FTP {review.ftp}W → <strong>{review.new_ftp}W</strong></>
                : <>No change: FTP stays at <strong>{review.ftp}W</strong></>}
            </div>
          </>
        )}
        {error && <div style={{ color: '#f97316', marginTop: 8 }}>{error}</div>}
      </div>
      <div className="cp-toast-actions">
        {asking && (
          <>
            <button onClick={answer} disabled={!rpe} className="cp-btn-primary" style={{ opacity: rpe ? 1 : 0.4 }}>Continue</button>
            <button onClick={() => decide(false)} className="cp-btn-secondary">Skip</button>
          </>
        )}
        {!asking && !!review.delta && (
          <>
            <button onClick={() => decide(true)} className="cp-btn-primary">Update FTP</button>
            <button onClick={() => decide(false)} className="cp-btn-secondary">Ignore</button>
          </>
        )}
        {!asking && !review.delta && (
          <button onClick={() => setReview(null)} className="cp-btn-primary">OK</button>
        )}
      </div>
    </div>
  )
}
