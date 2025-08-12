import React, { useMemo, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { db, auth } from '../firebase';
import {
  collection,
  addDoc,
  serverTimestamp,
  doc,
  getDoc,
} from 'firebase/firestore';

export default function PostDream() {
  const navigate = useNavigate();
  const user = auth.currentUser;

  // Prefill author stamp from auth + users/{uid}
  const [stamp, setStamp] = useState({
    displayName: user?.displayName || '',
    photoURL: user?.photoURL || '',
    email: user?.email || '',
    uid: user?.uid || '',
  });

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!auth.currentUser) return;
      try {
        const snap = await getDoc(doc(db, 'users', auth.currentUser.uid));
        if (alive && snap.exists()) {
          const d = snap.data();
          setStamp((s) => ({
            ...s,
            displayName: d.displayName || s.displayName,
            photoURL: d.photoURL || s.photoURL,
            email: d.email || s.email,
            uid: auth.currentUser.uid,
          }));
        }
      } catch {}
    })();
    return () => { alive = false; };
  }, []);

  const [title, setTitle]       = useState('');
  const [content, setContent]   = useState('');
  const [category, setCategory] = useState('');

  const [busy, setBusy]   = useState(false);
  const [error, setError] = useState('');

  const titleLeft   = useMemo(() => 80 - title.length, [title]);
  const contentLeft = useMemo(() => 1000 - content.length, [content]);

  const handlePost = async (e) => {
    e.preventDefault();
    setError('');

    if (!auth.currentUser) {
      setError('Please log in first.');
      return;
    }
    if (!title.trim() || !content.trim()) {
      setError('Please add a title and some content.');
      return;
    }

    setBusy(true);
    try {
      await addDoc(collection(db, 'dreams'), {
        title: title.trim(),
        content: content.trim(),
        category: (category || 'Uncategorized').trim(),
        userId: auth.currentUser.uid,
        user: auth.currentUser.email || '',
        authorDisplayName: stamp.displayName || auth.currentUser.displayName || '',
        authorPhotoURL: stamp.photoURL || auth.currentUser.photoURL || '',
        createdAt: serverTimestamp(),
        likedByUid: [],
        comments: [],
      });

      navigate('/', { replace: true });
    } catch (err) {
      console.error('[PostDream] addDoc failed', err);
      setError(err?.message || 'Error posting dream');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container" style={{ maxWidth: 720, margin: '24px auto 40px' }}>
      <h2 style={{ margin: 0 }}>✨ Post a Dream</h2>
      <p className="muted" style={{ marginTop: 6 }}>Share your story with the community.</p>

      {error ? <div className="error">{error}</div> : null}

      {/* Tiny author badge */}
      <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10 }}>
        <img
          src={stamp.photoURL || 'https://ui-avatars.com/api/?name=User&background=random&bold=true'}
          alt=""
          width={36}
          height={36}
          style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover' }}
          referrerPolicy="no-referrer"
        />
        <div>
          <div style={{ fontWeight: 700 }}>{stamp.displayName || stamp.email || 'You'}</div>
          <div className="hint">{stamp.email}</div>
        </div>
      </div>

      <div className="card auth-card" style={{ marginTop: 12 }}>
        <form onSubmit={handlePost} className="form-grid">
          <div className="span-2">
            <label>
              Title
              <input
                type="text"
                placeholder="A vivid night by the ocean…"
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, 80))}
                required
              />
            </label>
            <div className="hint" style={{ textAlign: 'right' }}>{titleLeft} characters left</div>
          </div>

          <div className="span-2">
            <label>
              Content
              <textarea
                placeholder="Describe your dream… What happened? How did it feel?"
                value={content}
                onChange={(e) => setContent(e.target.value.slice(0, 1000))}
                rows={8}
                required
              />
            </label>
            <div className="hint" style={{ textAlign: 'right' }}>{contentLeft} characters left</div>
          </div>

          <div className="span-2">
            <label>
              Category (optional)
              <input
                type="text"
                placeholder="e.g., Adventure, Nightmare, Flying"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                list="preset-cats"
              />
              <datalist id="preset-cats">
                <option value="Adventure" />
                <option value="Nightmare" />
                <option value="Flying" />
                <option value="Lucid" />
                <option value="Uncategorized" />
              </datalist>
              <div className="hint">If empty, we’ll use <strong>Uncategorized</strong>.</div>
            </label>
          </div>

          <div className="span-2" style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 6 }}>
            <button className="button" type="submit" disabled={busy}>
              {busy ? 'Posting…' : 'Post Dream'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
