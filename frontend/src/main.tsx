import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Shell from './components/Shell';
import Explore from './pages/Explore';
import Analytics from './pages/Analytics';
import Overview from './pages/analytics/Overview';
import ExposureByReach from './pages/analytics/ExposureByReach';
import ModelValidation from './pages/analytics/ModelValidation';
import SpatialPattern from './pages/analytics/SpatialPattern';
import Data from './pages/Data';
import Methods from './pages/Methods';
import Glaciers from './pages/Glaciers';
import './styles.css';
import './studio.css';
import './map-workspace.css';
import { WorkspaceProvider } from './context/WorkspaceContext';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WorkspaceProvider>
    <BrowserRouter>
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
    </BrowserRouter>
    </WorkspaceProvider>
  </React.StrictMode>
);
