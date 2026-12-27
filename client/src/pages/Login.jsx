import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { homePathFor, useAuth } from '../context/AuthContext';
import { getErrorMessage } from '../services/api';
import PasswordInput from '../components/PasswordInput';

const revealLetters = (text, startDelay = 0) => Array.from(text).map((letter, index) => (
  <span className="login-title-letter" style={{ animationDelay: `${startDelay + index * 75}ms` }} key={`${text}-${index}`}>
    {letter === ' ' ? ' ' : letter}
  </span>
));

function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const [form, setForm] = useState({ email: location.state?.email || '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!form.email.trim() || !form.password) {
      setError('Email and password are required.');
      return;
    }
    setLoading(true);
    try {
      const user = await login({ email: form.email.trim(), password: form.password });
      const from = location.state?.from;
      navigate(from && !from.startsWith('/login') ? from : homePathFor(user), { replace: true });
    } catch (requestError) {
      if (requestError.response?.data?.code === 'EMAIL_NOT_VERIFIED') {
        navigate(`/verify-email?email=${encodeURIComponent(form.email.trim())}`, { state: { notice: requestError.response.data.message, devOtp: requestError.response.data.details?.devOtp } });
        return;
      }
      setError(getErrorMessage(requestError, 'Unable to log in. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="login-page">
      <div className="login-stage">
        <section className="login-showcase" aria-label="ParkBay parking network">
          <div className="login-showcase-meta"><span><i /> PARKBAY / CITY NETWORK</span><span>EST. FOR YOUR EVERYDAY</span></div>
          <div className="login-showcase-copy">
            <p className="login-kicker">PARK A LITTLE BETTER</p>
            <h1 aria-label="Your city Your spot.">
              <span className="login-title-line" aria-hidden="true">{revealLetters('Your city')}</span>
              <span className="login-title-line" aria-hidden="true">{revealLetters('Your ', 760)}<em>{revealLetters('spot.', 1185)}</em></span>
            </h1>
            <p>Find your place in the city and get on with what matters.</p>
          </div>
          <div className="login-showcase-footer"><span>BOOK A SPOT IN SECONDS</span><span>01 — 03</span></div>
        </section>

        <section className="login-panel">
          <div className="login-panel-heading">
            <p className="login-panel-kicker">WELCOME BACK</p>
            <h2>Good to see<br />you <em>again.</em></h2>
            <p>Log in to pick up where you left off.</p>
          </div>

          {location.state?.notice && !error && <div role="status" className="login-notice">{location.state.notice}</div>}
          {error && <div role="alert" className="login-error">{error}</div>}

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <label>Email address
              <input name="email" type="email" value={form.email} onChange={handleChange} autoComplete="email" placeholder="you@example.com" required />
            </label>
            <label>Password
              <PasswordInput name="password" value={form.password} onChange={handleChange} autoComplete="current-password" placeholder="Enter your password" required />
            </label>
            <div className="login-form-options"><span>Secure sign in</span><Link to="/forgot-password">Forgot password?</Link></div>
            <button type="submit" disabled={loading}><span>{loading ? 'Logging in...' : 'Log in to ParkBay'}</span><b aria-hidden="true">&#8599;</b></button>
          </form>

          <p className="login-create-account">New to ParkBay? <Link to="/register">Create an account <span aria-hidden="true">&#8594;</span></Link></p>
          <div className="login-panel-foot"><span>© PARKBAY</span><span>MADE FOR THE WAY YOU MOVE</span></div>
        </section>
      </div>
    </main>
  );
}

export default Login;
