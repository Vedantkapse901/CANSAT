import { useState } from 'react';
import { api } from '../lib/api';
import { time, useApp, usePoll } from '../lib/app';
import type { Alert } from '../lib/types';
import { Badge, Card, Empty, ErrorBox, Loading } from '../components/ui';
import { severityTone } from './Dashboard';

export default function Alerts() {
  const p = useApp().me.preferences;
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const q = usePoll(() => api.page<Alert[]>(`/alerts?status=${status}&page=${page}`), [status, page], 10);
  const pages = q.data ? Math.max(1, Math.ceil(q.data.meta.total / q.data.meta.per_page)) : 1;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Alerts</h1>
      <div className="flex gap-1">{['all', 'open'].map((s) => <button key={s} className={`btn ${status === s ? 'btn-primary' : ''}`} onClick={() => { setStatus(s); setPage(1); }}>{s === 'all' ? 'All' : 'Active only'}</button>)}</div>
      <ErrorBox error={q.error} />
      {q.loading ? <Loading /> : (
        <Card>
          {!q.data?.data.length ? <Empty>No alerts to show.</Empty> : (
            <div className="overflow-x-auto"><table className="data"><thead><tr><th>Severity</th><th>Alert</th><th>Raised</th><th>State</th><th /></tr></thead><tbody>
              {q.data.data.map((a) => (
                <tr key={a.id}>
                  <td><Badge tone={severityTone[a.severity]}>{a.severity}</Badge></td><td>{a.message}</td><td>{time(a.triggered_at, p)}</td>
                  <td>{a.resolved_at ? `Resolved ${time(a.resolved_at, p)}` : 'Active'}</td>
                  <td className="text-right">{a.acknowledged_at ? <span className="text-xs text-muted">Acknowledged</span>
                    : <button className="btn" onClick={() => api.post(`/alerts/${a.id}/acknowledge`).then(q.refresh)}>Acknowledge</button>}</td>
                </tr>
              ))}
            </tbody></table></div>
          )}
          <div className="mt-3 flex items-center justify-end gap-2 text-sm">
            <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>Page {page} of {pages}
            <button className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </Card>
      )}
    </div>
  );
}
