import { Link } from 'react-router-dom';
import { Badge } from '../components/ui/Badge';
import { PageHeader } from '../components/ui/PageHeader';
import { FEATURES } from '../constants';

export function FeatureHomePage() {
  return (
    <>
      <PageHeader title="Home" />
      <p className="muted home-lead">Pick one place. Other tools are under Legacy tools in the sidebar.</p>
      <div className="feature-cards">
        {FEATURES.filter((feature) => feature.status === 'ready').map((feature) => (
          <article key={feature.key} className={`feature-card ${feature.status === 'ready' ? 'is-ready' : ''}`}>
            <div className="feature-card-head">
              <h2>{feature.label}</h2>
              <Badge tone={feature.status === 'ready' ? 'connected' : 'paused'}>{feature.badge}</Badge>
            </div>
            <p>{feature.blurb}</p>
            <Link className="btn" to={feature.to}>{feature.action}</Link>
          </article>
        ))}
      </div>
    </>
  );
}
