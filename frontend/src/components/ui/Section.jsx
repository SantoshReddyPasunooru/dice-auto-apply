export function Section({ title, subtitle, defaultOpen = false, children }) {
  return (
    <details className="section" open={defaultOpen || undefined}>
      <summary className="section-summary">
        <span className="section-title">{title}</span>
        {subtitle ? <span className="section-subtitle">{subtitle}</span> : null}
      </summary>
      <div className="section-body">{children}</div>
    </details>
  );
}
