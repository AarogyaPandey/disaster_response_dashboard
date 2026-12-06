import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Shell from './components/Shell';
import Explore from './pages/Explore';
import Analytics from './pages/Analytics';
import Data from './pages/Data';
import Methods from './pages/Methods';
import Glaciers from './pages/Glaciers';
import './styles.css';
import './studio.css';
import './map-polish.css';
import './map-v5.css';
import './map-v6.css';
import './map-v7.css';
import './map-v8.css';
import './map-v9.css';
import { WorkspaceProvider } from './context/WorkspaceContext';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WorkspaceProvider>
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Explore />} />
          <Route path="explore" element={<Explore />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="data" element={<Data />} />
          <Route path="glaciers" element={<Glaciers />} />
          <Route path="methods" element={<Methods />} />
        </Route>
      </Routes>
    </BrowserRouter>
    </WorkspaceProvider>
  </React.StrictMode>
);
