import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

function Navbar() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const isHome = location.pathname === '/';
  const isLogin = location.pathname === '/login';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const handleBack = () => {
    const historyIndex = window.history.state?.idx;
    if (typeof historyIndex === 'number' && historyIndex > 0) {
      navigate(-1);
      return;
    }

    navigate(location.pathname === '/' ? '/slots' : '/');
  };

  return (
    <header className={isHome ? 'home-navbar' : isLogin ? 'login-navbar' : 'border-b border-slate-200 bg-white'}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4" aria-label="Main navigation">
        {!isHome && (
          <button
            type="button"
            className={`navbar-back ${isLogin ? 'navbar-back-login' : 'navbar-back-default'}`}
            onClick={handleBack}
            aria-label="Go back"
          >
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M12.5 4.5 7 10l5.5 5.5M7.5 10H17" />
            </svg>
            <span>Back</span>
          </button>
        )}

        <Link className={`parkbay-brand ${isHome ? 'parkbay-brand-home' : ''}`} to="/" aria-label="ParkBay home">
          <span className="parkbay-brand-icon" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none">
              <path d="M7 25V7h9.2c5 0 8.3 2.7 8.3 7s-3.3 7-8.3 7h-3.5v4H7Z" />
              <path d="M12.7 16.5h3.1c1.7 0 2.7-.9 2.7-2.5s-1-2.5-2.7-2.5h-3.1v5Z" />
            </svg>
          </span>
          <span>Park<span className="parkbay-brand-accent">Bay</span></span>
        </Link>

        <div className={isHome ? 'home-nav-links' : isLogin ? 'login-nav-links' : 'flex items-center gap-5 text-sm font-medium text-slate-600'}>
          {!isHome && <Link to="/">Home</Link>}
          <Link className={location.pathname.startsWith('/slots') ? (isHome ? 'home-nav-active' : isLogin ? 'login-nav-active' : 'text-slate-950') : undefined} to="/slots">
            Slots
          </Link>
          {user && <Link to="/my-bookings">My bookings</Link>}
          {user?.role === 'admin' && <Link to="/admin/slots">Admin</Link>}
          {user ? (
            <>
              <span className="hidden text-slate-400 sm:inline">{user.name}</span>
              <button
                type="button"
                onClick={handleLogout}
                className="navbar-logout-button"
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link to="/login">Log in</Link>
              <Link
                to="/create-account"
                className="rounded-lg bg-slate-950 px-3 py-2 text-white transition hover:bg-slate-700"
              >
                Registration
              </Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}

export default Navbar;
