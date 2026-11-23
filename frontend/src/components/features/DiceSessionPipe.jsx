import { useRef, useState } from 'react';
import { useDiceSession } from '../../hooks/useDiceSession';
import { Badge } from '../ui/Badge';
import { DataTable } from '../ui/DataTable';

const DRAG_THRESHOLD_PX = 24;

function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return date.toDateString() === new Date().toDateString()
    ? time
    : `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}

const columns = [
  { key: 'company', label: 'Company' },
  {
    key: 'role',
    label: 'Job role',
    render: (row) => (row.job_url ? <a href={row.job_url} target="_blank" rel="noreferrer">{row.role}</a> : row.role || '—'),
  },
  { key: 'location', label: 'Location' },
  { key: 'work_type', label: 'Work type' },
  { key: 'applied_at', label: 'Applied time', render: (row) => formatTime(row.applied_at) },
  { key: 'recruiter_email', label: 'Recruiter email' },
  {
    key: 'email_sent',
    label: 'Email sent',
    render: (row) => (
      <input type="checkbox" checked={row.email_sent} readOnly aria-label={row.email_sent ? 'Email sent' : 'Email not sent'} />
    ),
  },
];

export function DiceSessionPipe() {
  const session = useDiceSession();
  const [open, setOpen] = useState(false);
  const dragStart = useRef(null);

  const running = Boolean(session?.running);

  function onPointerDown(event) {
    dragStart.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerUp(event) {
    const start = dragStart.current;
    dragStart.current = null;
    if (start == null) return;
    const moved = event.clientY - start;
    if (moved > DRAG_THRESHOLD_PX) setOpen(true);
    else if (moved < -DRAG_THRESHOLD_PX) setOpen(false);
    else setOpen((value) => !value);
  }

  return (
    <section className={`session-pipe ${running ? 'is-running' : ''}`}>
      <div className="pipe-body">
        <span className="pipe-name">dice-autoapply</span>
        <div className="pipe-stats">
          <span className="pipe-stat"><strong>{session?.applied ?? 0}</strong> applied this session</span>
          <Badge tone={running ? 'running' : 'stopped'}>{running ? 'Running' : 'Stopped'}</Badge>
          <span className="pipe-stat">Started <strong>{formatTime(session?.started_at)}</strong></span>
        </div>
      </div>
      <button
        type="button"
        className="pipe-handle"
        aria-expanded={open}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen((value) => !value);
          }
        }}
      >
        {open ? '▴ Hide details' : '▾ Drag down for details'}
      </button>
      {open ? (
        <div className="pipe-drawer">
          <DataTable
            columns={columns}
            rows={session?.jobs}
            empty={session?.started_at ? 'No applications yet in this session' : 'No Dice session yet — press Start on Dice Apply'}
          />
        </div>
      ) : null}
    </section>
  );
}
