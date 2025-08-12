import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { auth } from '../firebase';
import { ensureUserDoc } from '../lib/ensureUserDoc';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';

const friendlyAuthError = (code) => {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email/username or password.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please try again later.';
    case 'auth/invalid-email':
      return 'That email looks invalid.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your connection.';
    default:
      return 'Could not sign in. Please try again.';
  }
};

const isEmail = (v) => /\S+@\S+\.\S+/.test(v);
const sanitizeUsername = (s) => s.toLowerCase().trim().replace(/[^a-z0-9_]/g, '');

async function resolveEmailFromIdentifier(identifier) {
  const raw = identifier.trim();
  if (isEmail(raw)) return raw;
  const uname = sanitizeUsername(raw);
  if (!uname) throw new Error('NO_IDENTIFIER');

  const unameSnap = await getDoc(doc(db, 'usernames', uname));
  if (!unameSnap.exists()) throw new Error('USERNAME_NOT_FOUND');

  const uid = unameSnap.data()?.uid;
  if (!uid) throw new Error('USERNAME_NOT_FOUND');

  const userSnap = await getDoc(doc(db, 'users', uid));
  if (!userSnap.exists() || !userSnap.data()?.email) {
    throw new Error('NO_EMAIL_FOR_USERNAME');
  }
  return userSnap.data().email;
}

export default function Login() {
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [resetOpen, setResetOpen] = useState(false);
  const [resetInput, setResetInput] = useState('');
  const [resetMsg, setResetMsg] = useState('');

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const email = await resolveEmailFromIdentifier(identifier);
      const cred = await signInWithEmailAndPassword(auth, email, password);
      await ensureUserDoc(cred.user);

      const usnap = await getDoc(doc(db, 'users', cred.user.uid));
      const hasUsername = usnap.exists() && !!usnap.data()?.username;
      navigate(hasUsername ? '/' : '/signup?complete=1', { replace: true });
    } catch (err) {
      console.error(err);
      if (err?.message === 'USERNAME_NOT_FOUND') {
        setError('No account found for that username.');
      } else if (err?.message === 'NO_EMAIL_FOR_USERNAME') {
        setError('This username is missing an email. Please try email login.');
      } else if (err?.message === 'NO_IDENTIFIER') {
        setError('Enter your username or email.');
      } else {
        setError(friendlyAuthError(err.code));
      }
    } finally {
      setBusy(false);
    }
  };

  const continueWithGoogle = async () => {
    setError('');
    setBusy(true);
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(auth, provider);
      await ensureUserDoc(cred.user);

      const usnap = await getDoc(doc(db, 'users', cred.user.uid));
      const hasUsername = usnap.exists() && !!usnap.data()?.username;

      navigate(hasUsername ? '/' : '/signup?complete=1', { replace: true });
    } catch (err) {
      console.error(err);
      setError(friendlyAuthError(err.code));
    } finally {
      setBusy(false);
    }
  };

  const doReset = async (e) => {
    e?.preventDefault?.();
    setResetMsg('');
    setError('');
    setBusy(true);
    try {
      const email = await resolveEmailFromIdentifier((resetInput || identifier).trim());
      await sendPasswordResetEmail(auth, email);
      setResetMsg('Password reset email sent. Check your inbox.');
    } catch (err) {
      console.error(err);
      if (err?.message === 'USERNAME_NOT_FOUND') {
        setError('No account found for that username.');
      } else if (err?.message === 'NO_EMAIL_FOR_USERNAME') {
        setError('This username is missing an email. Please contact support.');
      } else if (err?.message === 'NO_IDENTIFIER') {
        setError('Enter your username or email to reset your password.');
      } else {
        setError(friendlyAuthError(err.code));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-layout">
      {/* LEFT: brand + tagline */}
      <div className="auth-left">
        <h1 className="brand-left-title">Zizzou</h1>
        <div className="brand-left-subtitle">Dream • Share • Connect</div>

        <ul className="auth-perks">
          <li><span className="dot" />Tell your dreams with a friendly audience</li>
          <li><span className="dot" />Like and discuss with others</li>
          <li><span className="dot" />Follow creators you love</li>
        </ul>
      </div>

      {/* RIGHT: form card */}
      <div className="auth-right">
        <div className="card auth-card">
          <h2 style={{ margin: 0 }}>Log in</h2>

          {error ? <div className="error">{error}</div> : null}

          <form onSubmit={onSubmit} className="form-grid" style={{ marginTop: 8 }}>
            <div className="span-2">
              <label>
                Username or email
                <input
                  type="text"
                  placeholder="your_username or you@example.com"
                  value={identifier}
                  onChange={(e)=>setIdentifier(e.target.value)}
                  autoComplete="username"
                  required
                />
              </label>
            </div>

            <div className="span-2">
              <label>
                Password
                <div style={{ position: 'relative' }}>
                  <input
                    type={showPw ? 'text' : 'password'}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e)=>setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    style={{
                      position: 'absolute', right: 8, top: 8,
                      background: 'none', border: 0, cursor: 'pointer', color: '#555',
                    }}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    title={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? '🙈' : '👁️'}
                  </button>
                </div>
              </label>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => { setResetOpen((v) => !v); setResetMsg(''); setError(''); setResetInput(identifier); }}
                  style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: '#555', textDecoration: 'underline' }}
                >
                  Forgot password?
                </button>
              </div>
            </div>

            <div className="span-2" style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 4 }}>
              <button className="button" type="submit" disabled={busy}>
                {busy ? 'Signing in…' : 'Log in'}
              </button>
            </div>
          </form>

          {resetOpen && (
            <div className="card" style={{ marginTop: 12, background: '#fffef6', borderColor: '#f8e8a6' }}>
              <h3 style={{ marginTop: 0 }}>Reset your password</h3>
              <p className="muted" style={{ marginTop: 0 }}>Enter your username or email and we’ll send a reset link.</p>
              <form onSubmit={doReset} style={{ display: 'grid', gap: 10 }}>
                <input
                  type="text"
                  placeholder="your_username or you@example.com"
                  value={resetInput}
                  onChange={(e)=>setResetInput(e.target.value)}
                  required
                />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="button" type="submit" disabled={busy}>
                    {busy ? 'Sending…' : 'Send reset link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setResetOpen(false); setResetMsg(''); }}
                    className="action-btn-ghost"
                  >
                    Cancel
                  </button>
                </div>
                {resetMsg && <div className="hint" style={{ color: '#0a7f3f' }}>{resetMsg}</div>}
              </form>
            </div>
          )}

          <div className="or-divider" style={{ marginTop: 16 }}>
            <span>or</span>
          </div>

          <button
            className="google-btn"
            onClick={continueWithGoogle}
            disabled={busy}
            type="button"
            title="Continue with Google"
          >
            <svg className="google-icon" viewBox="0 0 533.5 544.3" aria-hidden="true" focusable="false">
              <path fill="#4285F4" d="M533.5 278.4c0-17.4-1.6-34.1-4.7-50.2H272v95h146.7c-6.3 34-25 62.7-53.4 82v68h86.4c50.6-46.6 81.8-115.2 81.8-194.8z"/>
              <path fill="#34A853" d="M272 544.3c72.9 0 134.1-24.1 178.8-65.4l-86.4-68c-24 16.1-54.8 25.7-92.4 25.7-70.9 0-130.9-47.9-152.4-112.1H31.6v70.6C76 486 168.4 544.3 272 544.3z"/>
              <path fill="#FBBC05" d="M119.6 324.5c-10.9-32.7-10.9-68.1 0-100.8V153H31.6c-39.3 78.6-39.3 171.7 0 250.3l88-68.8z"/>
              <path fill="#EA4335" d="M272 107.3c39.6-.6 78 15.1 106.9 43.4l80-80C412.8 24 349.9-0.7 272 0 168.4 0 76 58.3 31.6 153l88 70.6C141.1 155.4 201.1 107.3 272 107.3z"/>
            </svg>
            <span>{busy ? 'Please wait…' : 'Continue with Google'}</span>
          </button>

          <p className="muted" style={{ marginTop: 14, fontSize: 14 }}>
            No account?{' '}
            <Link to="/signup" className="auth-link">
              Sign up
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
