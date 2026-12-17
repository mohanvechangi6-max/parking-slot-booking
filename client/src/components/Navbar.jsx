import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import NotificationBell from './NotificationBell';

function Navbar() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef(null);
  const isHome = location.pathname === '/';
  const isAuthPage = ['/login', '/register', '/create-account', '/verify-email', '/reset-password', '/forgot-password'].includes(location.pathname);
  const isOwnerPage = location.pathname.startsWith('/owner');

  useEffect(() => {
    setMenuOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!profileMenuOpen) return undefined;
    const closeFromOutside = (event) => {
      if (!profileMenuRef.current?.contains(event.target)) setProfileMenuOpen(false);
    };
    const closeFromEscape = (event) => {
      if (event.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', closeFromOutside);
    document.addEventListener('keydown', closeFromEscape);
    return () => {
      document.removeEventListener('mousedown', closeFromOutside);
      document.removeEventListener('keydown', closeFromEscape);
    };
  }, [profileMenuOpen]);

  if (location.pathname === '/parkings') return null;

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate('/login');
  };

  const handleBack = () => {
    if (typeof window.history.state?.idx === 'number' && window.history.state.idx > 0) navigate(-1);
    else navigate('/');
  };

  const linkClass = ({ isActive }) => (isActive ? (isHome ? 'home-nav-active' : isAuthPage ? 'login-nav-active' : 'pb-nav-active') : undefined);
  const close = () => setMenuOpen(false);

  return (
    <header className={isHome ? 'home-navbar' : isAuthPage ? 'login-navbar' : 'pb-navbar'}>
      <nav className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-4" aria-label="Main navigation">
        {!isHome && (
          <button type="button" className={`navbar-back ${isAuthPage ? 'navbar-back-login' : 'navbar-back-default'}`} onClick={handleBack} aria-label="Go back">
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5M7.5 10H17" /></svg>
            <span>Back</span>
          </button>
        )}

        <Link className={`parkbay-brand ${isHome ? 'parkbay-brand-home' : ''}`} to="/" aria-label="ParkBay home" onClick={close}>
          <span className="parkbay-brand-icon" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none">
              <path d="M7 25V7h9.2c5 0 8.3 2.7 8.3 7s-3.3 7-8.3 7h-3.5v4H7Z" />
              <path d="M12.7 16.5h3.1c1.7 0 2.7-.9 2.7-2.5s-1-2.5-2.7-2.5h-3.1v5Z" />
            </svg>
          </span>
          <span>Park<span className="parkbay-brand-accent">Bay</span></span>
        </Link>

        <button type="button" className={`pb-menu-toggle ${isHome || isAuthPage ? 'is-dark' : ''}`} aria-expanded={menuOpen} aria-controls="pb-nav-links" onClick={() => setMenuOpen((v) => !v)}>
          <span className="sr-only">Toggle menu</span>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d={menuOpen ? 'M6 6l12 12M18 6 6 18' : 'M4 7h16M4 12h16M4 17h16'} /></svg>
        </button>

        <div id="pb-nav-links" className={`${isHome ? 'home-nav-links' : isAuthPage ? 'login-nav-links' : 'pb-nav-links'} ${menuOpen ? 'is-open' : ''}`}>
          {!isOwnerPage && <NavLink className={linkClass} to="/" onClick={close}>Home</NavLink>}
          {!isOwnerPage && <NavLink className={linkClass} to="/parkings" onClick={close}>Slots</NavLink>}
          {user?.role === 'customer' && <NavLink className={linkClass} to="/dashboard" onClick={close}>Customer dashboard</NavLink>}
          {user?.role === 'owner' && <NavLink className={linkClass} to="/owner" onClick={close}>Owner dashboard</NavLink>}
          {user?.role === 'admin' && <NavLink className={linkClass} to="/admin" onClick={close}>Admin</NavLink>}
          {user ? (
            <>
              <NotificationBell dark={isHome || isAuthPage} />
              <div className="profile-menu" ref={profileMenuRef}>
                <button
                  type="button"
                  className="profile-menu-button"
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setProfileMenuOpen((open) => !open)}
                  title={user.email}
                >
                  {user.avatar?.url
                    ? <img src={user.avatar.url} alt="" />
                    : <span>{user.name?.[0]?.toUpperCase() || 'U'}</span>}
                  <b>{user.name?.split(' ')[0]}</b>
                </button>
                {profileMenuOpen && (
                  <div className="profile-menu-popover" role="menu">
                    <div className="profile-menu-identity">
                      <strong>{user.name}</strong>
                      <small>{user.email}</small>
                    </div>
                    <Link
                      role="menuitem"
                      to={user.role === 'customer' ? '/dashboard/profile' : user.role === 'owner' ? '/owner/profile' : '/admin'}
                      onClick={() => setProfileMenuOpen(false)}
                    >
                      Profile &amp; settings
                    </Link>
                    {(user.role === 'customer' || user.role === 'owner') && (
                      <Link
                        role="menuitem"
                        to={user.role === 'customer' ? '/dashboard/profile#password' : '/owner/profile'}
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        Change password
                      </Link>
                    )}
                    <button type="button" role="menuitem" onClick={handleLogout}>Log out</button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <NavLink className={linkClass} to="/login" onClick={close}>Log in</NavLink>
              <Link to="/register" onClick={close} className="rounded-lg bg-slate-950 px-3 py-2 text-white transition hover:bg-slate-700">Register</Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}

export default Navbar;
