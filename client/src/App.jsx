import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import Navbar from './components/Navbar';
import PrivateRoute from './components/PrivateRoute';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfigProvider } from './context/ConfigContext';
import { NotificationProvider } from './context/NotificationContext';
import AdminDashboard from './pages/admin/AdminDashboard';
import OwnerDashboard from './pages/owner/OwnerDashboard';
import CustomerDashboard from './pages/customer/CustomerDashboard';
import ParkingDetail from './pages/ParkingDetail';
import Login from './pages/Login';
import Home from './pages/Home';
import ForgotPassword from './pages/ForgotPassword';
import VerifyEmail from './pages/VerifyEmail';
import Parkings from './pages/Parkings';
import Register from './pages/Register';

// Notification links point at /bookings/:id; send each role to where it manages that booking.
function BookingRedirect() {
  const { id } = useParams();
  const { user } = useAuth();
  if (user?.role === 'admin') return <Navigate to="/admin/bookings" replace />;
  if (user?.role === 'owner') return <Navigate to="/owner/bookings" replace />;
  return <Navigate to={`/dashboard?booking=${id}`} replace />;
}

function App() {
  return (
    <ConfigProvider>
    <AuthProvider>
      <NotificationProvider>
        <BrowserRouter>
          <Navbar />
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ForgotPassword />} />
            <Route path="/verify-email" element={<VerifyEmail />} />
            <Route path="/register" element={<Register />} />
            <Route path="/create-account" element={<Register />} />
            <Route path="/parkings" element={<Parkings />} />
            <Route path="/parkings/:id" element={<ParkingDetail />} />
            <Route element={<PrivateRoute roles={['customer']} />}><Route path="/dashboard/*" element={<CustomerDashboard />} /></Route>
            <Route element={<PrivateRoute roles={['owner']} />}><Route path="/owner/*" element={<OwnerDashboard />} /></Route>
            <Route element={<PrivateRoute roles={['admin']} />}><Route path="/admin/*" element={<AdminDashboard />} /></Route>
            <Route element={<PrivateRoute />}><Route path="/bookings/:id" element={<BookingRedirect />} /></Route>
            <Route path="/" element={<Home />} />
            <Route path="*" element={<Navigate to="/parkings" replace />} />
          </Routes>
        </BrowserRouter>
      </NotificationProvider>
    </AuthProvider>
    </ConfigProvider>
  );
}

export default App;
