export function PageHeader({ title, badge }) {
  return (
    <div className="page-title">
      <h1>{title}</h1>
      {badge}
    </div>
  );
}
