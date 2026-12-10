import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Shell from './components/Shell';
const Explore = lazy(() => import('./pages/Explore'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Overview = lazy(() => import('./pages/analytics/Overview'));
const ExposureByReach = lazy(() => import('./pages/analytics/ExposureByReach'));
const ModelValidation = lazy(() => import('./pages/analytics/ModelValidation'));
const SpatialPattern = lazy(() => import('./pages/analytics/SpatialPattern'));
const Data = lazy(() => import('./pages/Data'));
const Methods = lazy(() => import('./pages/Methods'));
const Glaciers = lazy(() => import('./pages/Glaciers'));
import './styles.css';
import './studio.css';
import './map-workspace.css';
import { WorkspaceProvider } from './context/WorkspaceContext';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WorkspaceProvider>
    <BrowserRouter>
      <Suspense fallback={<div role="status" aria-live="polite" style={{ padding: 24 }}>Loading...</div>}>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Explore />} />
          <Route path="explore" element={<Explore />} />
          <Route path="analytics" element={<Analytics />}>
            <Route index element={<Navigate to="overview" replace />} />
            <Route path="overview" element={<Overview />} />
            <Route path="exposure" element={<ExposureByReach />} />
            <Route path="validation" element={<ModelValidation />} />
            <Route path="spatial-pattern" element={<SpatialPattern />} />
          </Route>
          <Route path="data" element={<Data />} />
          <Route path="glaciers" element={<Glaciers />} />
          <Route path="methods" element={<Methods />} />
        </Route>
      </Routes>
      </Suspense>
    </BrowserRouter>
    </WorkspaceProvider>
  </React.StrictMode>
);
