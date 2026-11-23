import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { LEGACY_LINKS, NAV, UPCOMING_FEATURE_LINKS } from '../../constants';
import { useProfile } from '../../context/ProfileContext';
import { Button } from '../ui/Button';

export function AppShell() {
  const { profile, selectedProfile, email, loading, error, logout, isAuthenticated, isAdmin } = useProfile();
  const location = useLocation();
  const flowView = location.pathname === '/flow' || location.pathname === '/legacy/flow';

  if (loading) {
    return <main className="main"><p className="muted">Loading session…</p></main>;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className={`shell ${flowView ? 'shell-flow' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="name">{isAdmin ? (profile?.name || 'Admin') : (selectedProfile?.name || email || 'Job Dashboard')}</div>
          <div className="email">{email}</div>
          {isAdmin && selectedProfile ? (
            <div className="sidebar-customer">Customer: {selectedProfile.name || selectedProfile.email}</div>
          ) : null}
          <div className="sidebar-actions">
            <Button variant="ghost" onClick={logout}>Logout</Button>
          </div>
        </div>
        <nav>
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className="nav-item">
              {item.label}
            </NavLink>
          ))}
        </nav>
        <details className="legacy-tools">
          <summary>Legacy tools</summary>
          {UPCOMING_FEATURE_LINKS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className="nav-item nav-legacy">
              {item.label}
            </NavLink>
          ))}
          {LEGACY_LINKS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className="nav-item nav-legacy">
              {item.label}
            </NavLink>
          ))}
        </details>
      </aside>
      <main className={`main ${flowView ? 'main-flow' : ''}`}>
        {error ? <p className="error-banner">API unavailable: {error}. Start the backend on port 4000.</p> : null}
        {loading ? <p className="muted">Loading profiles…</p> : <Outlet />}
      </main>
    </div>
  );
}
