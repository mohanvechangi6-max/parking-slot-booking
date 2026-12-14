import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import authService from '../services/authService';
import { getErrorMessage } from '../services/api';

// Handles both "send me a reset link" (/forgot-password) and "set a new
// password" (/reset-password?token=...) using the emailed one-time token.
function ForgotPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if (token) {
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError('Use at least 8 characters including a letter and a number.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }
    setLoading(true);
    try {
      if (token) {
        const response = await authService.resetPassword({ token, password, confirmPassword });
        navigate('/login', { replace: true, state: { notice: response.message } });
      } else {
        const response = await authService.forgotPassword(email.trim());
        setMessage(response.message);
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to reset your password. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="login-page">
      <div className="login-stage">
        <section className="login-showcase" aria-label="Password reset">
          <div className="login-showcase-meta"><span><i /> PARKBAY / ACCOUNT SECURITY</span><span>RESET</span></div>
          <div className="login-showcase-copy">
            <p className="login-kicker">IT HAPPENS</p>
            <h1>Back in <em>a minute.</em></h1>
            <p>{token ? 'Choose a new password. Other sessions will be signed out.' : 'We will email you a secure link to set a new password.'}</p>
          </div>
          <div className="login-showcase-footer"><span>LINKS EXPIRE IN 30 MINUTES</span><span>01 — 01</span></div>
        </section>
        <section className="login-panel">
          <div className="login-panel-heading">
            <p className="login-panel-kicker">{token ? 'NEW PASSWORD' : 'FORGOT PASSWORD'}</p>
            <h2>{token ? <>Set a new<br /><em>password.</em></> : <>Reset your<br /><em>password.</em></>}</h2>
          </div>
          {message && <div role="status" className="login-notice">{message}</div>}
          {error && <div role="alert" className="login-error">{error}</div>}
          <form className="login-form" onSubmit={handleSubmit} noValidate>
            {token ? (
              <>
                <label>New password
                  <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required />
                </label>
                <label>Confirm new password
                  <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" required />
                </label>
              </>
            ) : (
              <label>Email address
                <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" required />
              </label>
            )}
            <button type="submit" disabled={loading || (!token && !email.trim())}>
              <span>{loading ? 'Please wait...' : token ? 'Update password' : 'Email me a reset link'}</span><b aria-hidden="true">&#8599;</b>
            </button>
          </form>
          <p className="login-create-account">Remembered it? <Link to="/login">Back to log in <span aria-hidden="true">&#8594;</span></Link></p>
        </section>
      </div>
    </main>
  );
}

export default ForgotPassword;
