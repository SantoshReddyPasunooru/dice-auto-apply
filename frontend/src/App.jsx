import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { CompaniesPage } from './pages/CompaniesPage';
import { CompanyApplyCustomersPage } from './pages/CompanyApplyCustomersPage';
import { CompanyApplyPage } from './pages/CompanyApplyPage';
import { CompanyWorkflowPage } from './pages/CompanyWorkflowPage';
import { DashboardPage } from './pages/DashboardPage';
import { FeatureHomePage } from './pages/FeatureHomePage';
import { FeaturePlaceholderPage } from './pages/FeaturePlaceholderPage';
import { FlowPage } from './pages/FlowPage';
import { DicePage } from './pages/DicePage';
import { LoginPage } from './pages/LoginPage';
import { GmailPage } from './pages/GmailPage';
import { GmailFoundationPage } from './pages/GmailFoundationPage';
import { HandshakePage } from './pages/HandshakePage';
import { HomePage } from './pages/HomePage';
import { LinkedInApplyPage } from './pages/LinkedInApplyPage';
import { LinkedInOutreachPage } from './pages/LinkedInOutreachPage';
import { ProfilePage } from './pages/ProfilePage';
import { CustomerDetail, CustomerDirectory } from './pages/ProfilesPage';
import { ReportsPage } from './pages/ReportsPage';
import { ResumeTailorPage } from './pages/ResumeTailorPage';
import { RegisterPage } from './pages/RegisterPage';
import { useProfile } from './context/ProfileContext';

export default function App() {
  const { loading, isAuthenticated } = useProfile();

  if (loading) {
    return <main className="main"><p className="muted">Loading session…</p></main>;
  }

  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/register" element={isAuthenticated ? <Navigate to="/" replace /> : <RegisterPage />} />
      <Route path="/setup" element={<Navigate to="/register" replace />} />
      <Route element={isAuthenticated ? <AppShell /> : <Navigate to="/login" replace />}>
        <Route index element={<FeatureHomePage />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="profiles" element={<CustomerDirectory />} />
        <Route path="profiles/:email" element={<CustomerDetail />} />
        <Route path="dice" element={<FeaturePlaceholderPage featureKey="dice" />} />
        <Route path="companies/workflow" element={<CompanyWorkflowPage />} />
        <Route path="companies" element={<CompanyApplyPage />} />
        <Route path="companies/customers" element={<CompanyApplyCustomersPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="linkedin" element={<FeaturePlaceholderPage featureKey="linkedin" />} />
        <Route path="linkedin-apply" element={<FeaturePlaceholderPage featureKey="linkedin-apply" />} />
        <Route path="handshake" element={<FeaturePlaceholderPage featureKey="handshake" />} />
        <Route path="gmail" element={<GmailFoundationPage />} />
        <Route path="resume-tailor" element={<FeaturePlaceholderPage featureKey="resume-tailor" />} />
        <Route path="legacy" element={<HomePage />} />
        <Route path="legacy/gmail" element={<GmailPage />} />
        <Route path="legacy/linkedin" element={<LinkedInOutreachPage />} />
        <Route path="legacy/linkedin-apply" element={<LinkedInApplyPage />} />
        <Route path="legacy/dice" element={<DicePage />} />
        <Route path="legacy/handshake" element={<HandshakePage />} />
        <Route path="legacy/companies" element={<CompaniesPage />} />
        <Route path="legacy/flow" element={<FlowPage />} />
        <Route path="legacy/resume-tailor" element={<ResumeTailorPage />} />
        <Route path="legacy/profile" element={<ProfilePage />} />
        <Route path="flow" element={<Navigate to="/legacy/flow" replace />} />
        <Route path="profile" element={<Navigate to="/profiles" replace />} />
      </Route>
      <Route path="*" element={<Navigate to={isAuthenticated ? '/' : '/login'} replace />} />
    </Routes>
  );
}
