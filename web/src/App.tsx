import { lazy, Suspense } from 'react';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.tsx';
import { Loading } from './components/ui.tsx';
import { Home } from './pages/Home.tsx';

const Try = lazy(() => import('./pages/Try.tsx'));
const Events = lazy(() => import('./pages/Events.tsx'));
const EventPage = lazy(() => import('./pages/EventPage.tsx'));
const PassPage = lazy(() => import('./pages/PassPage.tsx'));
const MyPasses = lazy(() => import('./pages/MyPasses.tsx'));
const Scan = lazy(() => import('./pages/Scan.tsx'));
const Organize = lazy(() => import('./pages/Organize.tsx'));
const Manage = lazy(() => import('./pages/Manage.tsx'));
const Rules = lazy(() => import('./pages/Rules.tsx'));
const CircuitPage = lazy(() => import('./pages/CircuitPage.tsx'));
const Proof = lazy(() => import('./pages/Proof.tsx'));
const NotFound = lazy(() => import('./pages/NotFound.tsx'));

export function App() {
  return (
    <HashRouter>
      <Layout>
        <Suspense
          fallback={
            <div className="mx-auto max-w-[1240px] px-5">
              <Loading what="Opening" />
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/try" element={<Try />} />
            <Route path="/events" element={<Events />} />
            <Route path="/event/:id" element={<EventPage />} />
            <Route path="/pass/:id" element={<PassPage />} />
            <Route path="/passes" element={<MyPasses />} />
            <Route path="/scan" element={<Scan />} />
            <Route path="/scan/:eventId" element={<Scan />} />
            <Route path="/organize" element={<Organize />} />
            <Route path="/organize/:id" element={<Manage />} />
            <Route path="/rules" element={<Rules />} />
            <Route path="/circuit/:cpu/:id" element={<CircuitPage />} />
            <Route path="/proof" element={<Proof />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </Layout>
    </HashRouter>
  );
}
