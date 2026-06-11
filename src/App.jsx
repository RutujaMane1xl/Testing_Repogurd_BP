import { Routes, Route, Navigate } from "react-router-dom";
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
import Reports from "./pages/Reports.jsx";
import Users from "./pages/Users.jsx";
import Roles from "./pages/Roles.jsx";
import Notifications from "./pages/Notifications.jsx";
import Settings from "./pages/Settings.jsx";
import Profile from "./pages/Profile.jsx";
import CustomPatterns from "./pages/CustomPatterns.jsx";
import AuditLog from "./pages/AuditLog.jsx";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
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
        <Route path="/schedules" element={<Schedules />} />
        <Route path="/scans" element={<Scans />} />
        <Route path="/scans/:id" element={<ScanDetail />} />
        <Route path="/bugs" element={<Bugs />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/users" element={<Users />} />
        <Route path="/roles" element={<Roles />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/custom-patterns" element={<CustomPatterns />} />
        <Route path="/audit" element={<AuditLog />} />
        <Route path="/profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
