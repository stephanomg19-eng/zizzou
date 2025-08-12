// src/components/Signup.js
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  createUserWithEmailAndPassword,
  updateProfile,
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { ensureUserDoc } from '../lib/ensureUserDoc';

/* ---------- Country list ---------- */
const COUNTRIES = [
  "Tanzania","Kenya","Uganda","Rwanda","Burundi","Ethiopia","Egypt","South Africa","Nigeria","Ghana",
  "United States","Canada","Mexico","Brazil","Argentina","Chile","Colombia",
  "United Kingdom","Ireland","France","Germany","Italy","Spain","Portugal","Netherlands","Belgium","Sweden","Norway","Denmark","Poland",
  "Turkey","Ukraine","Russia","Saudi Arabia","United Arab Emirates","Israel",
  "India","Pakistan","Bangladesh","Sri Lanka","Nepal",
  "China","Japan","South Korea","Philippines","Indonesia","Malaysia","Singapore","Thailand","Vietnam",
  "Australia","New Zealand"
];

/* ---------- helpers ---------- */
const sanitizeUsername = (s) =>
  s.toLowerCase().trim().replace(/[^a-z0-9_]/g, '');

const isValidUsername = (u) => /^[a-z0-9_]{3,20}$/.test(u);

const formatYYYYMMDDLocal = (d = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};
const TODAY_STR = formatYYYYMMDDLocal();

const calcAge = (birthdateStr) => {
  if (!birthdateStr) return null;
  const bd = new Date(birthdateStr);
  if (Number.isNaN(bd.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - bd.getFullYear();
  const beforeBirthday =
    today.getMonth() < bd.getMonth() ||
    (today.getMonth() === bd.getMonth() && today.getDate() < bd.getDate());
  if (beforeBirthday) age -= 1;
  return Math.max(0, age);
};

/**
 * Atomically claim a username and update /users/{uid}.
 */
async function claimUsernameTx({ uid, username, birthdate, country }) {
  const uname = sanitizeUsername(username);
  const unameRef = doc(db, 'usernames', uname);
  const userRef = doc(db, 'users', uid);
  const age = calcAge(birthdate);

  await runTransaction(db, async (tx) => {
    const taken = await tx.get(unameRef);
    if (taken.exists()) throw new Error('USERNAME_TAKEN');

    tx.set(unameRef, { uid, createdAt: serverTimestamp() });
    tx.set(
      userRef,
      {
        username: uname,
        usernameLower: uname,
        birthdate,   // "YYYY-MM-DD"
        age,         // integer (nullable)
        country,     // e.g., "Tanzania"
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  });
}

export default function Signup() {
  const navigate = useNavigate();
  const location = useLocation();

  const [form, setForm] = useState({
    displayName: '',
    username: '',
    birthdate: '',
    country: '',
    email: '',
    password: '',
    confirm: '',
  });
  const [showPw, setShowPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Google completion flow state
  const [googleNeedsCompletion, setGoogleNeedsCompletion] = useState(null); // { uid, displayName, email }

  // Username availability (debounced)
  const [unameStatus, setUnameStatus] = useState('idle'); // idle | checking | available | taken
  useEffect(() => {
    const raw = form.username;
    const u = sanitizeUsername(raw);
    if (!u || !isValidUsername(u)) {
      setUnameStatus('idle');
      return;
    }
    setUnameStatus('checking');
    const t = setTimeout(async () => {
      try {
        const snap = await getDoc(doc(db, 'usernames', u));
        setUnameStatus(snap.exists() ? 'taken' : 'available');
      } catch {
        setUnameStatus('idle');
      }
    }, 450);
    return () => clearTimeout(t);
  }, [form.username]);

  const onChange = (e) => {
    const { name, value } = e.target;
    setForm((p) => ({ ...p, [name]: value }));
    setError('');
  };

  const validateBirthdate = (str) => {
    if (!str) return 'Please select your birthdate.';
    const bd = new Date(str);
    if (Number.isNaN(bd.getTime())) return 'Please select a valid birthdate.';
    const today = new Date(TODAY_STR);
    if (bd > today) return 'Birthdate cannot be in the future.';
    return '';
  };

  const validate = () => {
    const name = form.displayName.trim();
    const email = form.email.trim();
    const uname = sanitizeUsername(form.username);
    const emailOk = /\S+@\S+\.\S+/.test(email);

    if (!name) return 'Please enter your full name.';
    if (!isValidUsername(uname)) return 'Choose a username 3–20 chars.';
    if (unameStatus === 'taken') return 'That username is already taken.';

    const bdErr = validateBirthdate(form.birthdate);
    if (bdErr) return bdErr;

    if (!form.country) return 'Please select your country.';

    if (!emailOk) return 'Please enter a valid email.';
    if (form.password.length < 6) return 'Password must be at least 6 characters.';
    if (form.password !== form.confirm) return 'Passwords do not match.';
    return '';
  };

  // If already signed in: route home if profile is complete; otherwise, prompt Google completion.
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (!u) return;
      const qp = new URLSearchParams(location.search);
      if (qp.get('complete') === '1') return; // explicitly completing

      try {
        const usnap = await getDoc(doc(db, 'users', u.uid));
        const hasUsername = usnap.exists() && !!usnap.data()?.username;
        if (hasUsername) navigate('/', { replace: true });
        else {
          setGoogleNeedsCompletion({
            uid: u.uid,
            displayName: u.displayName || '',
            email: u.email || '',
          });
          setForm((p) => ({
            ...p,
            displayName: p.displayName || u.displayName || '',
            email: u.email || '',
          }));
        }
      } catch {
        // ignore
      }
    });
    return () => unsub();
  }, [navigate, location.search]);

  /* ---------------- Email sign up ---------------- */
  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const v = validate();
    if (v) return setError(v);

    const email = form.email.trim();
    const displayName = form.displayName.trim();
    const uname = sanitizeUsername(form.username);
    const birthdate = form.birthdate;
    const country = form.country;

    setBusy(true);
    try {
      const { user } = await createUserWithEmailAndPassword(auth, email, form.password);
      await updateProfile(user, { displayName });
      await ensureUserDoc({ ...user, displayName });
      await claimUsernameTx({ uid: user.uid, username: uname, birthdate, country });
      navigate('/', { replace: true });
    } catch (e) {
      console.error(e);
      if (e?.message === 'USERNAME_TAKEN') {
        setError('That username was just taken. Please choose another.');
      } else {
        setError('Signup failed. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  /* ---------------- Google sign up ---------------- */
  const continueWithGoogle = async () => {
    setError('');
    const provider = new GoogleAuthProvider();
    setBusy(true);
    try {
      const cred = await signInWithPopup(auth, provider);
      const user = cred.user;

      await ensureUserDoc(user);

      const uSnap = await getDoc(doc(db, 'users', user.uid));
      const hasUsername = uSnap.exists() && !!uSnap.data().username;

      if (hasUsername) {
        navigate('/', { replace: true });
      } else {
        setGoogleNeedsCompletion({
          uid: user.uid,
          displayName: user.displayName || '',
          email: user.email || '',
        });
        setForm((p) => ({
          ...p,
          displayName: p.displayName || user.displayName || '',
          email: user.email || '',
        }));
        window.scrollTo(0, 0);
      }
    } catch (e) {
      console.error(e);
      setError('Google sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  // If ?complete=1 we open the completion step for a currently authed user
  useEffect(() => {
    const qp = new URLSearchParams(location.search);
    if (qp.get('complete') === '1' && auth.currentUser) {
      const u = auth.currentUser;
      setGoogleNeedsCompletion({
        uid: u.uid,
        displayName: u.displayName || '',
        email: u.email || '',
      });
      setForm((p) => ({
        ...p,
        displayName: p.displayName || u.displayName || '',
        email: u.email || '',
      }));
      window.scrollTo(0, 0);
    }
  }, [location.search]);

  const completeGoogleProfile = async () => {
    setError('');
    const uname = sanitizeUsername(form.username);

    if (!isValidUsername(uname)) {
      setError('Choose a username 3–20 chars.');
      return;
    }
    if (unameStatus === 'taken') {
      setError('That username is already taken.');
      return;
    }
    const bdErr = validateBirthdate(form.birthdate);
    if (bdErr) {
      setError(bdErr);
      return;
    }
    if (!form.country) {
      setError('Please select your country.');
      return;
    }

    setBusy(true);
    try {
      await claimUsernameTx({
        uid: googleNeedsCompletion.uid,
        username: uname,
        birthdate: form.birthdate,
        country: form.country,
      });
      navigate('/', { replace: true });
    } catch (e) {
      console.error(e);
      if (e?.message === 'USERNAME_TAKEN') {
        setError('That username was just taken. Please choose another.');
      } else {
        setError('Could not finish profile. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  // Simple password strength (visual hint)
  const strength = useMemo(() => {
    const p = form.password;
    let s = 0;
    if (p.length >= 6) s++;
    if (/[A-Z]/.test(p)) s++;
    if (/[0-9]/.test(p)) s++;
    if (/[^A-Za-z0-9]/.test(p)) s++;
    return Math.min(s, 4);
  }, [form.password]);

  return (
    <div className="auth-layout auth-signup">
      {/* LEFT */}
      <div className="auth-left">
        <h1 className="brand-left-title">Zizzou</h1>
        <div className="brand-left-subtitle">Dream • Share • Connect</div>

        {/* compact perks under title */}
        <ul className="auth-perks">
          <li><span className="dot" />Tell your dreams with a friendly audience</li>
          <li><span className="dot" />Like and discuss with others</li>
          <li><span className="dot" />Follow creators you love</li>
        </ul>
      </div>

      {/* RIGHT */}
      <div className="auth-right">
        <div className="card auth-card">
          <h2 style={{ margin: 0 }}>Create your account</h2>

          {error ? <div className="error">{error}</div> : null}

          {/* Google completion flow */}
          {googleNeedsCompletion ? (
            <div className="card" style={{ background: '#fffef6', borderColor: '#f8e8a6' }}>
              <h3 style={{ marginTop: 0 }}>Finish your profile</h3>
              <p className="muted" style={{ marginTop: 0 }}>
                Welcome {googleNeedsCompletion.displayName || ''}! Choose a public username, your birthdate, and country.
              </p>

              <label>
                Username
                <input
                  name="username"
                  type="text"
                  placeholder="your_username"
                  value={form.username}
                  onChange={onChange}
                  autoComplete="username"
                  required
                />
                {/* (hint removed on purpose) */}
                {isValidUsername(sanitizeUsername(form.username)) && (
                  <div className={`status ${unameStatus}`}>
                    {unameStatus === 'checking' ? 'Checking…' :
                     unameStatus === 'available' ? 'Available ✓' :
                     unameStatus === 'taken' ? 'Taken ✗' : ''}
                  </div>
                )}
              </label>

              <label style={{ marginTop: 8 }}>
                Birthdate (required)
                <input
                  name="birthdate"
                  type="date"
                  value={form.birthdate}
                  onChange={onChange}
                  max={TODAY_STR}
                  required
                />
              </label>

              <label>
                Country (required)
                <select
                  name="country"
                  value={form.country}
                  onChange={onChange}
                  required
                >
                  <option value="">Select your country…</option>
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>

              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button className="button" disabled={busy} onClick={completeGoogleProfile}>
                  {busy ? 'Saving…' : 'Finish'}
                </button>
                <Link to="/" className="nav-link" style={{ alignSelf: 'center', color: '#111' }}>
                  Cancel
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* Email signup form */}
              <form onSubmit={onSubmit} className="form-grid" style={{ marginTop: 8 }}>
                <div>
                  <label>
                    Full name
                    <input
                      name="displayName"
                      type="text"
                      placeholder="e.g., Amani M."
                      value={form.displayName}
                      onChange={onChange}
                      autoComplete="name"
                      required
                    />
                  </label>
                </div>

                <div>
                  <label>
                    Username
                    <input
                      name="username"
                      type="text"
                      placeholder="your_username"
                      value={form.username}
                      onChange={onChange}
                      autoComplete="username"
                      required
                    />
                    {/* (hint removed on purpose) */}
                    {isValidUsername(sanitizeUsername(form.username)) && (
                      <div className={`status ${unameStatus}`}>
                        {unameStatus === 'checking' ? 'Checking…' :
                         unameStatus === 'available' ? 'Available ✓' :
                         unameStatus === 'taken' ? 'Taken ✗' : ''}
                      </div>
                    )}
                  </label>
                </div>

                <div>
                  <label>
                    Birthdate (required)
                    <input
                      name="birthdate"
                      type="date"
                      value={form.birthdate}
                      onChange={onChange}
                      max={TODAY_STR}
                      required
                    />
                  </label>
                </div>

                <div>
                  <label>
                    Country (required)
                    <select
                      name="country"
                      value={form.country}
                      onChange={onChange}
                      required
                    >
                      <option value="">Select your country…</option>
                      {COUNTRIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="span-2">
                  <label>
                    Email
                    <input
                      name="email"
                      type="email"
                      placeholder="you@example.com"
                      value={form.email}
                      onChange={onChange}
                      autoComplete="email"
                      required
                    />
                  </label>
                </div>

                <div>
                  <label>
                    Password
                    <div style={{ position: 'relative' }}>
                      <input
                        name="password"
                        type={showPw ? 'text' : 'password'}
                        placeholder="At least 6 characters"
                        value={form.password}
                        onChange={onChange}
                        autoComplete="new-password"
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

                    {/* strength bar */}
                    <div style={{ marginTop: 6 }}>
                      <div style={{ height: 6, background: '#eee', borderRadius: 999, overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${(strength / 4) * 100}%`,
                            height: '100%',
                            background: 'var(--brand)',
                          }}
                        />
                      </div>
                      <span className="hint">
                        Strength: {['Very weak', 'Weak', 'Okay', 'Good', 'Strong'][strength]}
                      </span>
                    </div>
                  </label>
                </div>

                <div>
                  <label>
                    Confirm password
                    <div style={{ position: 'relative' }}>
                      <input
                        name="confirm"
                        type={showConfirmPw ? 'text' : 'password'}
                        placeholder="Re-enter your password"
                        value={form.confirm}
                        onChange={onChange}
                        autoComplete="new-password"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPw((s) => !s)}
                        style={{
                          position: 'absolute', right: 8, top: 8,
                          background: 'none', border: 0, cursor: 'pointer', color: '#555',
                        }}
                        aria-label={showConfirmPw ? 'Hide password' : 'Show password'}
                        title={showConfirmPw ? 'Hide password' : 'Show password'}
                      >
                        {showConfirmPw ? '🙈' : '👁️'}
                      </button>
                    </div>
                  </label>
                </div>

                <div className="span-2" style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 4 }}>
                  <button className="button" disabled={busy} type="submit">
                    {busy ? 'Creating account…' : 'Sign up'}
                  </button>
                </div>
              </form>

              <div className="or-divider">
                <span>or</span>
              </div>

              {/* Google button */}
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
            </>
          )}

          <p className="muted" style={{ marginTop: 14, fontSize: 14 }}>
            Already have an account?{' '}
            <Link to="/login" className="auth-link">
              Log in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
