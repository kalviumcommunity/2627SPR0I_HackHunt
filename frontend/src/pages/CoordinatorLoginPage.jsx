import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

function CoordinatorLoginPage() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });

      if (!response.ok) {
        let message = response.status === 401
          ? 'Incorrect email or username and password.'
          : 'Sign-in failed. Please try again.';
        try {
          const body = await response.json();
          if (response.status !== 401 && typeof body.error?.message === 'string') {
            message = body.error.message;
          }
        } catch {
          // Keep the fallback for non-JSON error responses.
        }
        setError(message);
        return;
      }

      navigate('/admin', { replace: true });
    } catch {
      setError('Unable to sign in right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <p className="eyebrow">COORDINATOR PORTAL</p>
        <h1>Welcome back.</h1>
        <p className="login-copy">Sign in to manage HackHunt opportunities.</p>
        {searchParams.get('registered') === '1' && (
          <p className="auth-success" role="status">Your coordinator account is ready. Sign in to continue.</p>
        )}
        <form onSubmit={handleSubmit}>
          <label htmlFor="coordinator-identifier">Email address or username</label>
          <input
            id="coordinator-identifier"
            name="identifier"
            type="text"
            autoComplete="username"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            required
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <button className="login-submit" type="submit" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        {error && <p className="login-error" role="alert">{error}</p>}
        <p className="auth-switch">
          Need a coordinator account? <Link to="/signup/coordinator">Sign up</Link>
        </p>
        <Link className="back-link" to="/">← Back to opportunities</Link>
      </section>
    </main>
  )
}

export default CoordinatorLoginPage;
