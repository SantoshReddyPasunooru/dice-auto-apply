export function LogPanel({ lines }) {
  return (
    <pre className="log-panel">
      {lines?.length
        ? lines.map((entry, index) => <div key={`${entry.ts}-${index}`}>[{entry.ts}] {entry.line}</div>)
        : <div className="muted">Log output will show up here.</div>}
    </pre>
  );
}
