export const FLOW_NODES = [
  { id: 'job', step: '01', label: 'Job link', hint: 'Pick the profile that records, then the posting' },
  { id: 'record', step: '02', label: 'Record apply', hint: 'We prepare the playbook and fill the page; you review and submit' },
  { id: 'playbook', step: '03', label: 'Playbook', hint: 'Questions with {{profile.*}}' },
  { id: 'replay', step: '04', label: 'Replay others', hint: 'Check the profiles to apply next' },
  { id: 'resume', step: '05', label: 'Attach Resume', hint: 'Link a desktop resume, parse it, then fill' },
  { id: 'hitl', step: '06', label: 'Human fill', hint: 'Review proposed answers, then submit' },
  { id: 'done', step: '07', label: 'Done', hint: 'Confirmation and job status' },
];

export const STEP_ORDER = FLOW_NODES.map((node) => node.id);

const ROWS = [['job'], ['record'], ['playbook'], ['replay'], ['resume'], ['hitl'], ['done']];

const FLAG = {
  current: 'Now',
  blocked: 'Failed',
};

export function targetFromNodes(nodes = {}) {
  const blocked = FLOW_NODES.find((node) => nodes[node.id] === 'blocked');
  if (blocked) return blocked.id;
  const current = FLOW_NODES.find((node) => nodes[node.id] === 'current');
  if (current) return current.id;
  const lastDone = [...FLOW_NODES].reverse().find((node) => nodes[node.id] === 'done');
  return lastDone?.id || 'job';
}

export function walkPath(target) {
  const end = STEP_ORDER.indexOf(target);
  return end >= 0 ? STEP_ORDER.slice(0, end + 1) : STEP_ORDER;
}

export function statesFromVisible(path, visibleId, targetId, failed) {
  const vis = path.indexOf(visibleId);
  const states = Object.fromEntries(STEP_ORDER.map((id) => [id, 'idle']));
  path.forEach((id, index) => {
    if (index < vis) states[id] = 'done';
    else if (index === vis) states[id] = id === targetId && failed ? 'blocked' : 'current';
  });
  return states;
}

export function focusCopy(nodes = {}, latest) {
  const entry = Object.entries(nodes).find(([, state]) => state === 'current' || state === 'blocked');
  const node = FLOW_NODES.find((item) => item.id === entry?.[0]);
  if (!node) return latest?.status === 'applied' ? 'Submitted' : 'Waiting for a job link';
  if (entry[1] === 'blocked' || latest?.status === 'failed') return `Failed at ${node.label}`;
  if (latest?.status === 'recording') return 'Fill the job page — we are recording';
  if (latest?.status === 'running') return 'Applying now — watch the headed browser';
  if (latest?.status === 'paused' && latest?.current_step === 'resume') return 'Attach a resume from the desktop';
  if (latest?.status === 'paused' && latest?.current_step === 'hitl') return 'Waiting for you to fill a missing question';
  if (latest?.status === 'applied' && latest?.current_step === 'done') return 'Submitted';
  if (latest?.status === 'applied') return `Now: ${node.label}`;
  return `Now: ${node.label}`;
}

export function ApplyFlowGraph({ nodes = {}, selected, latest, onSelect }) {
  return (
    <ol className="flow-timeline">
      {ROWS.map((row) => (
        <li key={row.join('-')} className={rowClass(row, nodes)}>
          <span className="flow-rail" aria-hidden="true">
            {row.map((id) => (
              <i key={id} className={`flow-dot is-${nodes[id] || 'idle'}`} />
            ))}
          </span>
          <div className="flow-single">
            {row.map((id) => {
              const node = FLOW_NODES.find((item) => item.id === id);
              const state = nodes[id] || 'idle';
              return (
                <button
                  key={id}
                  type="button"
                  className={`flow-node is-${state} ${selected === id ? 'is-selected' : ''}`}
                  onClick={() => onSelect(id)}
                >
                  <span className="flow-node-index">{node.step}</span>
                  <span className="flow-node-copy">
                    <strong>{node.label}</strong>
                    <em>{subtitle(id, latest, node.hint, state)}</em>
                  </span>
                  {FLAG[state] ? <span className="flow-node-flag">{FLAG[state]}</span> : null}
                </button>
              );
            })}
          </div>
        </li>
      ))}
    </ol>
  );
}

function rowClass(row, display) {
  const active = row.some((id) => display[id] === 'current' || display[id] === 'blocked');
  const anyDone = row.some((id) => display[id] === 'done');
  const passed = anyDone && row.every((id) => display[id] === 'done' || display[id] === 'idle');
  const failed = row.some((id) => display[id] === 'blocked');
  return [
    'flow-row',
    active ? 'is-active' : '',
    passed ? 'is-passed' : '',
    failed ? 'is-failed' : '',
  ].filter(Boolean).join(' ');
}

function subtitle(id, latest, fallback, state) {
  if (state === 'done') return 'Passed';
  if (state === 'blocked') return latest?.error_text || 'Failed';
  if (!latest) return fallback;
  if (id === 'job') return latest.job_title || fallback;
  if (id === 'record') return latest.status === 'recording' ? 'Fill the headed form' : fallback;
  if (id === 'playbook') return latest.playbook_text ? 'Template ready' : fallback;
  if (id === 'replay') return latest.mode === 'replay' ? 'Local LLM applying' : fallback;
  if (id === 'resume') return latest.current_step === 'resume' ? 'Link a desktop resume' : fallback;
  if (id === 'hitl') return latest.status === 'paused' ? 'Remaining questions' : fallback;
  if (id === 'done') return latest.status === 'applied' ? 'Marked applied' : fallback;
  return fallback;
}
