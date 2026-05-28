import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './hooks/useAuth.jsx';
import AuthScreen from './components/auth/AuthScreen.jsx';
import CahootLibrary from './components/library/CahootLibrary.jsx';
import CreateCahootFlow from './components/create/CreateCahootFlow.jsx';
import JoinCahoot from './components/join/JoinCahoot.jsx';
import CahootDetail from './components/cahoot/CahootDetail.jsx';
import EmbedCahoot from './components/cahoot/EmbedCahoot.jsx';
import AboutMePage from './components/profile/AboutMePage.jsx';
import PlotPage from './components/scheme/PlotPage.jsx';

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: 13 }}>…</div>;
  if (!user) return <Navigate to="/auth" replace />;
  return children;
}

export default function App() {
  const { user } = useAuth();

  return (
    <Routes>
      <Route path="/auth" element={user ? <Navigate to="/" replace /> : <AuthScreen />} />
      <Route path="/join/:code" element={<JoinCahoot />} />
      <Route path="/" element={<RequireAuth><CahootLibrary /></RequireAuth>} />
      <Route path="/create" element={<RequireAuth><CreateCahootFlow /></RequireAuth>} />
      <Route path="/cahoot/:id" element={<RequireAuth><CahootDetail /></RequireAuth>} />
      <Route path="/cahoot/:id/waypoint/:waypointId/plot" element={<RequireAuth><PlotPage /></RequireAuth>} />
      <Route path="/me" element={<RequireAuth><AboutMePage /></RequireAuth>} />
      <Route path="/embed/:id" element={<EmbedCahoot />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
