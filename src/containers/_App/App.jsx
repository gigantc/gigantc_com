import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { AuthProvider } from '@/contexts/AuthContext';
import Home from '@/containers/Home/Home';
import Doomscroll from '@/containers/Doomscroll/Doomscroll';
import ProtectedRoute from '@/components/ProtectedRoute/ProtectedRoute';
import Loader from '@/components/Loader/Loader';
import './App.scss';

// admin-only routes load on demand so drag-and-drop and login code stay out of the main bundle
const Admin = lazy(() => import('@/containers/Admin/Admin'));
const Login = lazy(() => import('@/containers/Login/Login'));

const App = () => {
  return (
    <AuthProvider>
      <Router>
        <Suspense fallback={<Loader />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/doomscroll" element={<Doomscroll />} />
            <Route path="/login" element={<Login />} />
            <Route
              path="/admin"
              element={
                <ProtectedRoute>
                  <Admin />
                </ProtectedRoute>
              }
            />
          </Routes>
        </Suspense>
      </Router>
    </AuthProvider>
  );
};

export default App;
