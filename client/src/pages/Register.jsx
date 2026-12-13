import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

function Register() {
  const navigate = useNavigate();
  const { register } = useAuth();
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    role: 'user',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (event) => {
    setForm((currentForm) => ({ ...currentForm, [event.target.name]: event.target.value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (!form.name.trim() || !form.email.trim() || !form.phone.trim() || !form.password || !form.confirmPassword || !form.role) {
      setError('Please complete every field to register.');
      return;
    }

    const phoneDigits = form.phone.replace(/\D/g, '');
    if (phoneDigits.length < 7 || phoneDigits.length > 15) {
      setError('Enter a valid phone number with 7 to 15 digits.');
      return;
    }

    if (form.password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const { confirmPassword, ...userData } = form;
      await register(userData);
      navigate('/slots', { replace: true });
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to create your account. Please try again.');
    } finally {
      setLoading(false);
    }
  };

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
          <div className="register-showcase-foot"><span>LIVE PARKING NETWORK</span><span>25.2048 N / 55.2708 E</span></div>
        </div>

        <div className="register-form-panel">
          <div className="register-form-heading">
            <p className="register-kicker">Get started</p>
            <h2>Registration</h2>
            <p>Create an account to find parking or register as a parking owner.</p>
          </div>

        {error && (
          <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form className="register-form" onSubmit={handleSubmit}>
          <label>
            Full name
            <input
              name="name"
              value={form.name}
              onChange={handleChange}
              autoComplete="name"
              placeholder="Your full name"
              required
            />
          </label>

          <label>
            Email
            <input
              name="email"
              type="email"
              value={form.email}
              onChange={handleChange}
              autoComplete="email"
              placeholder="you@example.com"
              required
            />
          </label>

          <label>
            Phone number
            <input
              name="phone"
              type="tel"
              inputMode="tel"
              value={form.phone}
              onChange={handleChange}
              autoComplete="tel"
              placeholder="+91 98765 43210"
              required
            />
          </label>

          <label>
            Select role
            <select name="role" value={form.role} onChange={handleChange} required>
              <option value="user">Customer</option>
              <option value="owner">Parking Owner</option>
            </select>
          </label>

          <div className="register-password-grid">
            <label>
              Password
              <input
                name="password"
                type="password"
                value={form.password}
                onChange={handleChange}
                autoComplete="new-password"
                placeholder="6+ characters"
                required
              />
            </label>

            <label>
              Confirm password
              <input
                name="confirmPassword"
                type="password"
                value={form.confirmPassword}
                onChange={handleChange}
                autoComplete="new-password"
                placeholder="Repeat password"
                required
              />
            </label>
          </div>

          <button
            className="register-submit"
            type="submit"
            disabled={loading}
          >
            {loading ? 'Registering...' : 'Register'}
          </button>
        </form>

        <p className="register-login-link">
          Already registered? <Link to="/login">Log in</Link>
        </p>
        </div>
      </section>
    </main>
  );
}

export default Register;
