import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { homePathFor, useAuth } from '../context/AuthContext';
import authService from '../services/authService';
import { getErrorMessage } from '../services/api';

function VerifyEmail() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { verifyOtp } = useAuth();
  const [email, setEmail] = useState(params.get('email') || '');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(location.state?.notice || '');
  // Only sent by a local development API that has no SMTP configured.
  const [devOtp, setDevOtp] = useState(location.state?.devOtp || '');
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(60);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(otp)) {
      setError('Enter the 6-digit code from your email.');
      return;
    }
    setLoading(true);
    try {
      const user = await verifyOtp({ email: email.trim(), otp });
      navigate(homePathFor(user), { replace: true });
    } catch (requestError) {
      if (requestError.response?.data?.code === 'ALREADY_VERIFIED') {
        navigate('/login', { replace: true, state: { email, notice: 'Your email is already verified. Please log in.' } });
        return;
      }
      setError(getErrorMessage(requestError, 'Verification failed. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setError('');
    try {
      const response = await authService.resendOtp(email.trim());
      setNotice(response.message);
      if (response.devOtp) setDevOtp(response.devOtp);
      setCooldown(60);
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not resend the code.'));
    }
  };

  return (
    <main className="login-page">
      <div className="login-stage">
        <section className="login-showcase" aria-label="Email verification">
          <div className="login-showcase-meta"><span><i /> PARKBAY / ACCOUNT SECURITY</span><span>STEP 2 OF 2</span></div>
          <div className="login-showcase-copy">
            <p className="login-kicker">ONE LAST STEP</p>
            <h1>Check your <em>inbox.</em></h1>
            <p>We sent a 6-digit code to confirm the email address belongs to you.</p>
          </div>
          <div className="login-showcase-footer"><span>CODES EXPIRE IN 10 MINUTES</span><span>02 — 02</span></div>
        </section>

        <section className="login-panel">
          <div className="login-panel-heading">
            <p className="login-panel-kicker">VERIFY EMAIL</p>
            <h2>Enter your<br /><em>code.</em></h2>
            <p>Didn't get it? Check spam, or request a new code.</p>
          </div>
          {notice && !error && <div role="status" className="login-notice">{notice}</div>}
          {error && <div role="alert" className="login-error">{error}</div>}
          {devOtp && (
            <div role="status" className="login-notice" style={{ borderStyle: 'dashed' }}>
              <strong>Development mode:</strong> email is not set up (no SMTP), so the code was not emailed.
              Your code is <strong style={{ fontSize: '1.25em', letterSpacing: '0.2em' }}>{devOtp}</strong>{' '}
              <button type="button" onClick={() => setOtp(devOtp)} style={{ textDecoration: 'underline' }}>Fill it in</button>
            </div>
          )}
          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <label>Email address
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
            </label>
            <label>Verification code
              <input
                className="pb-otp-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
                required
                autoFocus
              />
            </label>
            <div className="login-form-options">
              <span>Code sent to your email</span>
              <button type="button" className="pb-link-button" onClick={handleResend} disabled={cooldown > 0 || !email}>
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
              </button>
            </div>
            <button type="submit" disabled={loading}><span>{loading ? 'Verifying...' : 'Verify and continue'}</span><b aria-hidden="true">&#8599;</b></button>
          </form>
          <p className="login-create-account">Wrong account? <Link to="/register">Register again <span aria-hidden="true">&#8594;</span></Link></p>
        </section>
      </div>
    </main>
  );
}

export default VerifyEmail;
