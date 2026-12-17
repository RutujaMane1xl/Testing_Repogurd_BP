import { lazy, Suspense } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { Spinner } from "./components/ui.jsx";
import { RequireAuth } from "./auth.jsx";
import Layout from "./components/Layout.jsx";
import Login from "./pages/Login.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Projects from "./pages/Projects.jsx";
import ProjectDetail from "./pages/ProjectDetail.jsx";
import Repositories from "./pages/Repositories.jsx";
import Schedules from "./pages/Schedules.jsx";
import Scans from "./pages/Scans.jsx";
import ScanDetail from "./pages/ScanDetail.jsx";
import Bugs from "./pages/Bugs.jsx";
import BugHistory from "./pages/BugHistory.jsx";
import IssueGroups from "./pages/IssueGroups.jsx";
import Reports from "./pages/Reports.jsx";
import Users from "./pages/Users.jsx";
import Roles from "./pages/Roles.jsx";
import Notifications from "./pages/Notifications.jsx";
import Settings from "./pages/Settings.jsx";
import Profile from "./pages/Profile.jsx";
import CustomPatterns from "./pages/CustomPatterns.jsx";
import FormValidationAudit from "./pages/FormValidationAudit.jsx";
import DatabaseAdvisor from "./pages/DatabaseAdvisor.jsx";
import DependencySecurity from "./pages/DependencySecurity.jsx";
import DependencySettings from "./pages/DependencySettings.jsx";
import AuditLog from "./pages/AuditLog.jsx";
import Register from "./pages/Register.jsx";
import AcceptInvite from "./pages/AcceptInvite.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import Members from "./pages/Members.jsx";
import OrganizationSettings from "./pages/OrganizationSettings.jsx";
import AiSettings from "./pages/AiSettings.jsx";
import CommonFeatures from "./pages/CommonFeatures.jsx";
import FeatureStatusApi from "./pages/FeatureStatusApi.jsx";
import AiUsage from "./pages/AiUsage.jsx";
import Platform from "./pages/Platform.jsx";
import EmailLogs from "./pages/EmailLogs.jsx";
import EmailPreferences from "./pages/EmailPreferences.jsx";
import Support from "./pages/Support.jsx";
import VisitorLogs from "./pages/VisitorLogs.jsx";
import IpSecurity from "./pages/IpSecurity.jsx";
import RepositorySecurity from "./pages/RepositorySecurity.jsx";
import TeamAccess from "./pages/TeamAccess.jsx";
import GithubAudit from "./pages/GithubAudit.jsx";
import Maintenance from "./pages/Maintenance.jsx";
import GoogleSso from "./pages/GoogleSso.jsx";
import DataPlatforms from "./pages/DataPlatforms.jsx";
import OurOtherProducts from "./pages/OurOtherProducts.jsx";
import ErrorHub from "./pages/ErrorHub.jsx"; // error-hub-integration@1.1.0
// Page Performance (eight tabs, charts, the guide) is loaded on first open so
// it stays out of the main bundle every other page pays for.
const PagePerformance = lazy(() => import("./pages/PagePerformance.jsx"));
const Loading = () => <div className="py-16 grid place-items-center"><Spinner className="w-6 h-6" /></div>;

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/accept-invite" element={<AcceptInvite />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/projects/:id" element={<ProjectDetail />} />
        <Route path="/repositories" element={<Repositories />} />
        <Route path="/form-validation-audit" element={<FormValidationAudit />} />
        <Route path="/database-advisor" element={<DatabaseAdvisor />} />
        <Route path="/dependency-security" element={<DependencySecurity />} />
        <Route path="/dependency-settings" element={<DependencySettings />} />
        <Route path="/schedules" element={<Schedules />} />
        <Route path="/scans" element={<Scans />} />
        <Route path="/scans/:id" element={<ScanDetail />} />
        <Route path="/bugs" element={<Bugs />} />
        <Route path="/bug-history" element={<BugHistory />} />
        <Route path="/issue-groups" element={<IssueGroups />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/page-performance" element={<Suspense fallback={<Loading />}><PagePerformance /></Suspense>} />
        <Route path="/users" element={<Users />} />
        <Route path="/roles" element={<Roles />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/custom-patterns" element={<CustomPatterns />} />
        <Route path="/audit" element={<AuditLog />} />
        <Route path="/members" element={<Members />} />
        <Route path="/organization" element={<OrganizationSettings />} />
        <Route path="/ai-settings" element={<AiSettings />} />
        <Route path="/common-features" element={<CommonFeatures />} />
        <Route path="/feature-status-api" element={<FeatureStatusApi />} />
        <Route path="/ai-usage" element={<AiUsage />} />
        <Route path="/platform" element={<Platform />} />
        <Route path="/email-logs" element={<EmailLogs />} />
        <Route path="/email-preferences" element={<EmailPreferences />} />
        <Route path="/support" element={<Support />} />
        <Route path="/visitor-logs" element={<VisitorLogs />} />
        <Route path="/ip-security" element={<IpSecurity />} />
        <Route path="/repository-security" element={<RepositorySecurity />} />
        <Route path="/team-access" element={<TeamAccess />} />
        <Route path="/github-audit" element={<GithubAudit />} />
        <Route path="/maintenance" element={<Maintenance />} />
        <Route path="/google-sso" element={<GoogleSso />} />
        <Route path="/data-platforms" element={<DataPlatforms />} />
        <Route path="/error-hub" element={<ErrorHub />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/our-other-products" element={<OurOtherProducts />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
