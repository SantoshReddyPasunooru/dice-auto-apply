export function Badge({ tone = 'stopped', children, ...props }) {
  return (
    <span className={`badge ${tone}`} {...props}>
      <span className="dot" />
      {children}
    </span>
  );
}
