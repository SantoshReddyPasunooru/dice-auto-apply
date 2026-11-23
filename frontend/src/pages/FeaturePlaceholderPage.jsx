import { Link } from 'react-router-dom';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { FEATURES } from '../constants';
import { useProfile } from '../context/ProfileContext';

export function FeaturePlaceholderPage({ featureKey }) {
  const feature = FEATURES.find((item) => item.key === featureKey);
  const { selectedProfile } = useProfile();
  const passport = selectedProfile?.passport || {};

  if (!feature) {
    return (
      <>
        <PageHeader title="Coming soon" />
        <p className="muted">This page is not ready yet.</p>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={feature.label}
        badge={<Badge tone="paused">{feature.phase || feature.badge}</Badge>}
      />
      <Card>
        <p>{feature.placeholder || feature.blurb}</p>
        <div className="feature-row">
          <span>
            {selectedProfile
              ? `Customer: ${selectedProfile.name || selectedProfile.email}`
              : 'Pick a customer in Profiles first.'}
          </span>
          {passport.label ? (
            <Badge tone={passport.ready ? 'connected' : 'paused'}>
              {passport.ready ? passport.label : 'Finish Profile'}
            </Badge>
          ) : null}
        </div>
        {feature.note ? <p className="muted">{feature.note}</p> : null}
        <div className="row">
          <Button disabled>{feature.primary || 'Start'}</Button>
          <Link className="btn btn-ghost" to="/profiles">Go to customers</Link>
        </div>
        {feature.helper ? <p className="muted">{feature.helper}</p> : null}
      </Card>
    </>
  );
}
