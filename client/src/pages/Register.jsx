import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import authService from '../services/authService';
import { getErrorField, getErrorMessage } from '../services/api';
import PasswordInput from '../components/PasswordInput';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const validate = (form) => {
  const errors = {};
  if (form.name.trim().length < 2) errors.name = 'Enter your full name.';
  else if (!/^[\p{L}\p{M}' .-]+$/u.test(form.name.trim())) errors.name = 'Use letters, spaces, apostrophes, dots or hyphens only.';
  if (!emailPattern.test(form.email.trim())) errors.email = 'Enter a valid email address.';
  if (form.phone.trim()) {
    const digits = form.phone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15 || !/^\+?[\d\s\-()]+$/.test(form.phone.trim())) errors.phone = 'Enter a valid phone number with 7 to 15 digits.';
  }
  if (!['customer', 'owner'].includes(form.role)) errors.role = 'Choose an account type.';
  if (form.password.length < 8) errors.password = 'Use at least 8 characters.';
  else if (!/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) errors.password = 'Include at least one letter and one number.';
  if (form.confirmPassword !== form.password) errors.confirmPassword = 'Passwords do not match.';
  return errors;
};

function Register() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', confirmPassword: '', role: 'customer' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
    setErrors((current) => ({ ...current, [event.target.name]: undefined }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    const nextErrors = validate(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setLoading(true);
    try {
      const response = await authService.register({ ...form, name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim() });
      navigate(`/verify-email?email=${encodeURIComponent(response.email)}`, { state: { notice: response.message, devOtp: response.devOtp } });
    } catch (requestError) {
      const field = getErrorField(requestError);
      const message = getErrorMessage(requestError, 'Unable to create your account. Please try again.');
      if (field && field in form) setErrors((current) => ({ ...current, [field]: message }));
      else setError(message);
    } finally {
      setLoading(false);
    }
  };

  const fieldError = (name) => errors[name] && <small className="register-field-error mt-1 block text-sm font-semibold normal-case tracking-normal text-red-700" role="alert" id={`${name}-error`}>{errors[name]}</small>;
  const aria = (name) => ({ 'aria-invalid': Boolean(errors[name]), 'aria-describedby': errors[name] ? `${name}-error` : undefined });

  return (
    <main className="register-page">
      <video className="register-page-video" autoPlay muted loop playsInline aria-hidden="true" tabIndex={-1}>
        <source src="https://cdn.dribbble.com/userupload/10586254/file/original-7100e936682a32119c4f00b3ac9d6c77.mp4" type="video/mp4" />
      </video>
      <section className="register-shell">
        <div className="register-showcase">
          <div className="register-showcase-top"><span>ParkBay</span><span>01 / 03</span></div>
          <div className="register-showcase-copy">
            <p className="register-kicker">Your parking, simplified</p>
            <h1>Arrive<br /><em>better.</em></h1>
            <p>One account for clear availability, effortless reservations, and calmer city days.</p>
          </div>
          <div className="register-scan-card">
            <div><span className="scan-dot" /> Network status</div>
            <strong>Ready to park</strong>
            <span className="scan-line" />
          </div>
          <div className="register-showcase-foot"><span>LIVE PARKING NETWORK</span><span>EMAIL-VERIFIED ACCOUNTS</span></div>
        </div>

        <div className="register-form-panel">
          <div className="register-form-heading">
            <p className="register-kicker">Get started</p>
            <h2>Registration</h2>
            <p>Create an account to find parking or register as a parking owner. We'll email you a code to verify your address.</p>
          </div>

          {error && <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

          <form className="register-form" onSubmit={handleSubmit} noValidate>
            <label>Full name
              <input name="name" value={form.name} onChange={handleChange} autoComplete="name" placeholder="Your full name" required {...aria('name')} />
              {fieldError('name')}
            </label>
            <label>Email
              <input name="email" type="email" value={form.email} onChange={handleChange} autoComplete="email" placeholder="you@example.com" required {...aria('email')} />
              {fieldError('email')}
            </label>
            <label>Phone number
              <input name="phone" type="tel" inputMode="tel" value={form.phone} onChange={handleChange} autoComplete="tel" placeholder="+91 98765 43210" {...aria('phone')} />
              {fieldError('phone')}
            </label>
            <label>Select role
              <select name="role" value={form.role} onChange={handleChange} required {...aria('role')}>
                <option value="customer">Customer</option>
                <option value="owner">Parking Owner</option>
              </select>
              {fieldError('role')}
            </label>
            <div className="register-password-grid">
              <label>Password
                <PasswordInput name="password" value={form.password} onChange={handleChange} autoComplete="new-password" placeholder="New password" required {...aria('password')} />
                {fieldError('password')}
              </label>
              <label>Confirm password
                <PasswordInput name="confirmPassword" value={form.confirmPassword} onChange={handleChange} autoComplete="new-password" placeholder="Repeat password" required {...aria('confirmPassword')} />
                {fieldError('confirmPassword')}
              </label>
              <p className="register-password-hint">At least 8 characters, with a letter and a number.</p>
            </div>
            <button className="register-submit" type="submit" disabled={loading}>{loading ? 'Creating account...' : 'Register'}</button>
          </form>

          <p className="register-login-link">Already registered? <Link to="/login">Log in</Link></p>
        </div>
      </section>
    </main>
  );
}

export default Register;
