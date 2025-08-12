// src/components/Profile.js
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { auth, db, storage } from '../firebase';
import {
  doc, getDoc, setDoc, serverTimestamp,
  query, where, getDocs, collection, limit as qLimit, getCountFromServer,
} from 'firebase/firestore';
import {
  updateProfile,
  updateEmail,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  sendEmailVerification,
  GoogleAuthProvider,
  reauthenticateWithPopup,
  deleteUser,
} from 'firebase/auth';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';

import PostDream from './PostDream';
import MyDreams from './MyDreams';

export default function Profile() {
  const me = auth.currentUser;
  const uid = me?.uid;

  // Tabs (default to My Dreams)
  const [activeTab, setActiveTab] = useState('mydreams'); // 'mydreams' | 'post' | 'settings'

  // Header stats
  const [followerCount, setFollowerCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);

  // Profile fields
  const [displayName, setDisplayName] = useState(me?.displayName || '');
  const [username, setUsername]       = useState('');
  const [bio, setBio]                 = useState('');
  const [country, setCountry]         = useState('');
  const [birthdate, setBirthdate]     = useState('');
  const [photoURL, setPhotoURL]       = useState(me?.photoURL || '');

  // UI
  const [loading, setLoading] = useState(true);
  const [saving, setSaving]   = useState(false);
  const [saved, setSaved]     = useState(false);
  const [error, setError]     = useState('');

  // Upload
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);

  // Username validation
  const [unameState, setUnameState] = useState('idle'); // idle | invalid | checking | taken | ok
  const unameNormalized = useMemo(() => (username || '').trim().toLowerCase(), [username]);

  // Account security
  const hasPasswordProvider = me?.providerData?.some(p => p.providerId === 'password') || false;

  // Change Email
  const [secEmail, setSecEmail]       = useState(me?.email || '');
  const [secNewEmail, setSecNewEmail] = useState('');
  const [secCurrentPw, setSecCurrentPw] = useState('');
  const [secBusyEmail, setSecBusyEmail] = useState(false);
  const [secMsgEmail, setSecMsgEmail]   = useState('');

  // Change Password
  const [secNewPw, setSecNewPw]   = useState('');
  const [secNewPw2, setSecNewPw2] = useState('');
  const [secBusyPw, setSecBusyPw] = useState(false);
  const [secMsgPw, setSecMsgPw]   = useState('');

  // Delete account
  const [delConfirm, setDelConfirm] = useState('');
  const [delPw, setDelPw]           = useState('');
  const [delBusy, setDelBusy]       = useState(false);
  const [delMsg, setDelMsg]         = useState('');

  // Load Firestore user doc + header stats
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!uid) return;
      try {
        const snap = await getDoc(doc(db, 'users', uid));
        if (snap.exists()) {
          const d = snap.data();
          if (!alive) return;
          setDisplayName(d.displayName || me?.displayName || '');
          setUsername(d.username || '');
          setBio(d.bio || '');
          setCountry(d.country || '');
          setBirthdate(d.birthdate || '');
          setPhotoURL(d.photoURL || me?.photoURL || '');
        } else {
          await setDoc(doc(db, 'users', uid), {
            email: me?.email || '',
            displayName: me?.displayName || '',
            photoURL: me?.photoURL || '',
            createdAt: serverTimestamp(),
          }, { merge: true });
        }

        // Followers / Following counts
        try {
          const followersRef = collection(db, 'users', uid, 'followers');
          const followingRef = collection(db, 'users', uid, 'following');
          const [f1, f2] = await Promise.all([
            getCountFromServer(followersRef),
            getCountFromServer(followingRef),
          ]);
          if (!alive) return;
          setFollowerCount(f1.data().count || 0);
          setFollowingCount(f2.data().count || 0);
        } catch {}
      } catch (e) {
        console.error('Load user doc failed', e);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  // Local username rule
  const validateLocal = (val) => /^[a-zA-Z0-9_]{3,20}$/.test(val) ? 'ok' : 'invalid';

  // Debounce username uniqueness
  useEffect(() => {
    let alive = true;
    setUnameState('idle');
    const v = (username || '').trim();
    if (!v) return setUnameState('idle');

    if (validateLocal(v) === 'invalid') return setUnameState('invalid');

    const t = setTimeout(async () => {
      try {
        setUnameState('checking');
        const qy = query(collection(db, 'users'), where('usernameLower', '==', v.toLowerCase()));
        const snap = await getDocs(qy);
        let taken = false;
        snap.forEach((docu) => { if (docu.id !== uid) taken = true; });
        if (!alive) return;
        setUnameState(taken ? 'taken' : 'ok');
      } catch {
        if (!alive) return;
        setUnameState('ok');
      }
    }, 350);

    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unameNormalized]);

  // Avatar upload
  const onPickAvatar = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !uid) return;
    setUploading(true);
    setUploadPct(0);
    try {
      const storageRef = ref(storage, `avatars/${uid}/${Date.now()}_${file.name}`);
      const task = uploadBytesResumable(storageRef, file);
      task.on('state_changed', (snap) => {
        const pct = Math.round((snap.bytesTransferred / snap.totalBytes) * 100);
        setUploadPct(pct);
      });
      await task;
      const url = await getDownloadURL(task.snapshot.ref);
      setPhotoURL(url);
      setSaved(false);
    } catch (e) {
      console.error('Upload failed', e);
      alert(e?.message || 'Failed to upload image.');
    } finally {
      setUploading(false);
      setUploadPct(0);
    }
  };

  // Save profile
  const handleSave = async (e) => {
    e.preventDefault();
    if (!uid) return;
    setError('');
    setSaved(false);

    if (username && (unameState === 'invalid' || unameState === 'taken' || unameState === 'checking')) {
      return setError('Please choose a valid, available username.');
    }

    try {
      setSaving(true);
      await updateProfile(auth.currentUser, {
        displayName: displayName.trim(),
        photoURL: photoURL || null,
      });
      await setDoc(doc(db, 'users', uid), {
        displayName: displayName.trim(),
        username: username.trim() || null,
        usernameLower: username ? username.trim().toLowerCase() : null,
        bio: bio.trim(),
        country: country.trim(),
        birthdate: birthdate || null,
        photoURL: photoURL || null,
        updatedAt: serverTimestamp(),
        email: me?.email || null,
      }, { merge: true });
      setSaved(true);
    } catch (e) {
      console.error('Save failed', e);
      setError(e?.message || 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  // Reauth helpers
  const reauthWithCurrentPassword = async (pw) => {
    if (!me?.email) throw new Error('No email on account.');
    if (!pw) throw new Error('Enter your current password.');
    const cred = EmailAuthProvider.credential(me.email, pw);
    await reauthenticateWithCredential(me, cred);
  };
  const reauthWithGooglePopup = async () => {
    const provider = new GoogleAuthProvider();
    await reauthenticateWithPopup(me, provider);
  };

  // Change Email
  const onChangeEmail = async (e) => {
    e.preventDefault();
    setSecMsgEmail('');
    if (!secNewEmail || secNewEmail === me?.email) {
      return setSecMsgEmail('Enter a different email address.');
    }
    try {
      setSecBusyEmail(true);
      if (hasPasswordProvider) {
        await reauthWithCurrentPassword(secCurrentPw);
      } else {
        await reauthWithGooglePopup();
      }
      await updateEmail(me, secNewEmail.trim());
      setSecEmail(secNewEmail.trim());
      setSecMsgEmail('Email updated. Please verify your new email.');
      try { await sendEmailVerification(me); } catch {}
      setSecNewEmail('');
      setSecCurrentPw('');
    } catch (err) {
      console.error('Update email error', err);
      setSecMsgEmail(err?.message || 'Failed to update email.');
    } finally {
      setSecBusyEmail(false);
    }
  };

  // Change Password
  const onChangePassword = async (e) => {
    e.preventDefault();
    setSecMsgPw('');
    if (!secNewPw || secNewPw.length < 6) {
      return setSecMsgPw('New password must be at least 6 characters.');
    }
    if (secNewPw !== secNewPw2) {
      return setSecMsgPw('Passwords do not match.');
    }
    try {
      setSecBusyPw(true);
      if (!hasPasswordProvider) {
        return setSecMsgPw('This account uses a provider without a password. Link an email/password credential first.');
      }
      await reauthWithCurrentPassword(secCurrentPw);
      await updatePassword(me, secNewPw);
      setSecMsgPw('Password updated successfully.');
      setSecNewPw('');
      setSecNewPw2('');
      setSecCurrentPw('');
    } catch (err) {
      console.error('Update password error', err);
      setSecMsgPw(err?.message || 'Failed to update password.');
    } finally {
      setSecBusyPw(false);
    }
  };

  // Delete account + cleanup
  const deleteAllMyContent = async () => {
    const pageSize = 200;
    while (true) {
      const qy = query(collection(db, 'dreams'), where('userId', '==', uid), qLimit(pageSize));
      const snap = await getDocs(qy);
      if (snap.empty) break;
      for (const d of snap.docs) {
        // delete comments under this dream
        const commentsSnap = await getDocs(collection(db, 'dreams', d.id, 'comments'));
        const toDelete = [];
        commentsSnap.forEach((c) => toDelete.push(c.ref));
        while (toDelete.length) {
          const chunk = toDelete.splice(0, 400);
          const { writeBatch } = await import('firebase/firestore');
          const batchDel = writeBatch(db);
          chunk.forEach((refDoc) => batchDel.delete(refDoc));
          await batchDel.commit();
        }
        const { writeBatch } = await import('firebase/firestore');
        const batchOne = writeBatch(db);
        batchOne.delete(d.ref);
        await batchOne.commit();
      }
      if (snap.size < pageSize) break;
    }
    const { writeBatch } = await import('firebase/firestore');
    const batchFinal = writeBatch(db);
    batchFinal.delete(doc(db, 'users', uid));
    await batchFinal.commit();
  };

  const onDeleteAccount = async (e) => {
    e.preventDefault();
    setDelMsg('');
    if ((delConfirm || '').trim().toUpperCase() !== 'DELETE') {
      return setDelMsg('Type DELETE to confirm.');
    }
    try {
      setDelBusy(true);
      if (hasPasswordProvider) {
        await reauthWithCurrentPassword(delPw || secCurrentPw);
      } else {
        await reauthWithGooglePopup();
      }
      await deleteAllMyContent();
      await deleteUser(me);
    } catch (err) {
      console.error('Delete account error', err);
      setDelMsg(err?.message || 'Failed to delete account.');
      setDelBusy(false);
    }
  };

  if (loading) return <div className="container"><div className="loader" /></div>;

  const handleTag = username ? `@${username}` : uid ? `@${uid.slice(0, 6)}` : '';

  return (
    <div className="container" style={{ maxWidth: 960, margin: '24px auto 40px' }}>
      {/* ===== Profile Header (avatar + username + followers/following) ===== */}
      <div className="card" style={{ padding: 16, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <img
            src={photoURL || 'https://ui-avatars.com/api/?name=U&background=random&bold=true'}
            alt=""
            width={72}
            height={72}
            style={{ width: 72, height: 72, borderRadius: '50%', objectFit: 'cover' }}
            referrerPolicy="no-referrer"
          />
          <div style={{ minWidth: 220, flex: 1 }}>
            <div style={{ fontWeight: 800, fontSize: 18, lineHeight: 1.2 }}>
              {displayName || 'You'}
            </div>
            <div className="muted" style={{ fontSize: 13 }}>{handleTag}</div>
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <div className="chip" title="Followers">
              Followers: <strong>{followerCount}</strong>
            </div>
            <div className="chip" title="Following">
              Following: <strong>{followingCount}</strong>
            </div>
            <button
              className="btn btn-outline"
              onClick={() => setActiveTab('settings')}
              title="Edit Profile"
            >
              Edit Profile
            </button>
          </div>
        </div>
      </div>

      {/* Tabs: My Dreams → Post Dream → Settings */}
      <div className="tab-buttons" style={{ position: 'sticky', top: 0, zIndex: 1, background: 'transparent' }}>
        <button
          className={activeTab === 'mydreams' ? 'tab active' : 'tab'}
          onClick={() => setActiveTab('mydreams')}
        >
          📋 My Dreams
        </button>
        <button
          className={activeTab === 'post' ? 'tab active' : 'tab'}
          onClick={() => setActiveTab('post')}
        >
          📝 Post Dream
        </button>
        <button
          className={activeTab === 'settings' ? 'tab active' : 'tab'}
          onClick={() => setActiveTab('settings')}
        >
          ⚙️ Settings
        </button>
      </div>

      <div className="tab-content">
        {activeTab === 'mydreams' && <MyDreams />}
        {activeTab === 'post' && <PostDream />}

        {activeTab === 'settings' && (
          <>
            {/* Profile settings */}
            <div className="card auth-card" style={{ paddingTop: 18, marginBottom: 16 }}>
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 10 }}>
                <img
                  src={photoURL || 'https://ui-avatars.com/api/?name=U&background=random&bold=true'}
                  alt=""
                  width={72}
                  height={72}
                  style={{ width: 72, height: 72, borderRadius: '50%', objectFit: 'cover' }}
                  referrerPolicy="no-referrer"
                />
                <div style={{ display: 'grid', gap: 6 }}>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>
                    {displayName || me?.email || 'You'}
                  </div>
                  <div className="hint" style={{ fontSize: 13 }}>
                    Public Profile: <Link to={`/u/${uid}`}>/u/{uid?.slice(0, 6)}</Link>
                  </div>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <label className="btn btn-outline" style={{ margin: 0 }}>
                      <input type="file" accept="image/*" onChange={onPickAvatar} style={{ display: 'none' }} />
                      Change Photo
                    </label>
                    {uploading && <div className="hint">{uploadPct}%</div>}
                  </div>
                </div>
              </div>

              <form onSubmit={handleSave} className="form-grid" style={{ marginTop: 10 }}>
                <div className="span-2">
                  <label>
                    Display Name
                    <input
                      type="text"
                      placeholder="e.g., Stephano"
                      value={displayName}
                      onChange={(e) => { setDisplayName(e.target.value); setSaved(false); }}
                    />
                  </label>
                </div>

                <div className="span-1">
                  <label>
                    Username (Public)
                    <input
                      type="text"
                      placeholder="e.g., stephano_254"
                      value={username}
                      onChange={(e) => { setUsername(e.target.value); setSaved(false); }}
                    />
                  </label>
                  <div className="hint" style={{ minHeight: 18 }}>
                    {username ? (
                      unameState === 'invalid' ? <span style={{ color: '#b42318' }}>3–20 letters, numbers, or underscores.</span> :
                      unameState === 'checking' ? <span>Checking…</span> :
                      unameState === 'taken' ? <span style={{ color: '#b42318' }}>That username is taken.</span> :
                      <span style={{ color: 'green' }}>Looks Good ✓</span>
                    ) : 'Pick something memorable.'}
                  </div>
                </div>

                <div className="span-1">
                  <label>
                    Country
                    <input
                      list="countries"
                      placeholder="Tanzania"
                      value={country}
                      onChange={(e) => { setCountry(e.target.value); setSaved(false); }}
                    />
                    <datalist id="countries">
                      <option value="Tanzania" />
                      <option value="Kenya" />
                      <option value="Uganda" />
                      <option value="Rwanda" />
                      <option value="Nigeria" />
                      <option value="South Africa" />
                      <option value="United States" />
                      <option value="United Kingdom" />
                      <option value="India" />
                    </datalist>
                  </label>
                </div>

                <div className="span-1">
                  <label>
                    Birthdate
                    <input
                      type="date"
                      value={birthdate}
                      onChange={(e) => { setBirthdate(e.target.value); setSaved(false); }}
                    />
                  </label>
                </div>

                <div className="span-2">
                  <label>
                    Bio
                    <textarea
                      rows={4}
                      placeholder="Tell people a little about you…"
                      value={bio}
                      onChange={(e) => { setBio(e.target.value); setSaved(false); }}
                    />
                  </label>
                </div>

                {error && <div className="span-2" style={{ color: '#b00020' }}>{error}</div>}
                {saved && !error && <div className="span-2" style={{ color: 'green' }}>Saved ✓</div>}

                <div className="span-2" style={{ display: 'flex', gap: 10 }}>
                  <button className="btn btn-brand" type="submit" disabled={saving || uploading || unameState === 'checking'}>
                    {saving ? 'Saving…' : 'Save Changes'}
                  </button>
                  <Link className="btn btn-outline" to={`/u/${uid}`} target="_blank" rel="noreferrer">
                    View Public Profile
                  </Link>
                </div>
              </form>
            </div>

            {/* Account security */}
            <div className="card auth-card">
              <h3 style={{ marginTop: 0 }}>🔐 Account</h3>
              <div className="form-grid" style={{ marginTop: 8 }}>
                {/* Current email */}
                <div className="span-2">
                  <label>
                    Current Email
                    <input type="email" value={secEmail} readOnly />
                  </label>
                  {me && !me.emailVerified && (
                    <div className="hint">
                      Not Verified •{' '}
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={async () => { try { await sendEmailVerification(me); alert('Verification email sent.'); } catch {} }}
                      >
                        Send Verification
                      </button>
                    </div>
                  )}
                </div>

                {/* Change Email */}
                <div className="span-2" style={{ borderTop: '1px dashed #eee', paddingTop: 12 }}>
                  <h4 style={{ margin: '0 0 6px' }}>Change Email</h4>
                  <div className="form-grid">
                    <div className="span-1">
                      <label>
                        New Email
                        <input
                          type="email"
                          placeholder="new-email@example.com"
                          value={secNewEmail}
                          onChange={(e) => setSecNewEmail(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="span-1">
                      {hasPasswordProvider ? (
                        <label>
                          Current Password
                          <input
                            type="password"
                            placeholder="••••••••"
                            value={secCurrentPw}
                            onChange={(e) => setSecCurrentPw(e.target.value)}
                          />
                        </label>
                      ) : (
                        <div className="hint" style={{ paddingTop: 28 }}>
                          You’ll Re-Authenticate With Google.
                        </div>
                      )}
                    </div>
                    <div className="span-2" style={{ display: 'flex', gap: 10 }}>
                      <button className="btn btn-outline" onClick={onChangeEmail} disabled={secBusyEmail}>
                        {secBusyEmail ? 'Updating…' : 'Update Email'}
                      </button>
                      <div className="hint" style={{ alignSelf: 'center' }}>
                        {hasPasswordProvider
                          ? 'We’ll Ask For Your Current Password To Confirm.'
                          : 'A Recent Login May Be Required.'}
                      </div>
                    </div>
                    {secMsgEmail && <div className="span-2" style={{ color: /updated|verify/i.test(secMsgEmail) ? 'green' : '#b00020' }}>{secMsgEmail}</div>}
                  </div>
                </div>

                {/* Change Password */}
                <div className="span-2" style={{ borderTop: '1px dashed #eee', paddingTop: 12 }}>
                  <h4 style={{ margin: '0 0 6px' }}>Change Password</h4>
                  {!hasPasswordProvider ? (
                    <div className="hint">
                      This Account Doesn’t Use A Password (e.g., Google Sign-In). Link An Email/Password Credential To Add One.
                    </div>
                  ) : (
                    <div className="form-grid">
                      <div className="span-1">
                        <label>
                          Current Password
                          <input
                            type="password"
                            placeholder="••••••••"
                            value={secCurrentPw}
                            onChange={(e) => setSecCurrentPw(e.target.value)}
                          />
                        </label>
                      </div>
                      <div className="span-1" />
                      <div className="span-1">
                        <label>
                          New Password
                          <input
                            type="password"
                            placeholder="At Least 6 Characters"
                            value={secNewPw}
                            onChange={(e) => setSecNewPw(e.target.value)}
                          />
                        </label>
                      </div>
                      <div className="span-1">
                        <label>
                          Confirm New Password
                          <input
                            type="password"
                            placeholder="Repeat New Password"
                            value={secNewPw2}
                            onChange={(e) => setSecNewPw2(e.target.value)}
                          />
                        </label>
                      </div>
                      <div className="span-2" style={{ display: 'flex', gap: 10 }}>
                        <button className="btn btn-outline" onClick={onChangePassword} disabled={secBusyPw}>
                          {secBusyPw ? 'Updating…' : 'Update Password'}
                        </button>
                        <div className="hint" style={{ alignSelf: 'center' }}>
                          Keep It Memorable And Unique.
                        </div>
                      </div>
                      {secMsgPw && <div className="span-2" style={{ color: /updated/i.test(secMsgPw) ? 'green' : '#b00020' }}>{secMsgPw}</div>}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Danger zone */}
            <div className="card auth-card" style={{ border: '1px solid #ffd6d6', background: '#fffafa' }}>
              <h3 style={{ marginTop: 0, color: '#b42318' }}>⚠️ Danger Zone</h3>
              <p className="hint" style={{ color: '#7a271a' }}>
                Deleting Your Account Will Remove Your Profile And All Of Your Posts & Comments. This Action Is Permanent.
              </p>

              <form onSubmit={onDeleteAccount} className="form-grid" style={{ marginTop: 8 }}>
                <div className="span-2">
                  <label>
                    Type <strong>DELETE</strong> To Confirm
                    <input
                      type="text"
                      placeholder="DELETE"
                      value={delConfirm}
                      onChange={(e) => setDelConfirm(e.target.value)}
                    />
                  </label>
                </div>

                {hasPasswordProvider ? (
                  <div className="span-1">
                    <label>
                      Current Password
                      <input
                        type="password"
                        placeholder="••••••••"
                        value={delPw}
                        onChange={(e) => setDelPw(e.target.value)}
                      />
                    </label>
                  </div>
                ) : (
                  <div className="span-1">
                    <div className="hint" style={{ paddingTop: 28 }}>
                      You’ll Re-Authenticate With Google In A Popup.
                    </div>
                  </div>
                )}

                <div className="span-1" />

                <div className="span-2" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <button
                    type="submit"
                    disabled={
                      delBusy ||
                      (delConfirm.trim().toUpperCase() !== 'DELETE') ||
                      (hasPasswordProvider && !delPw)
                    }
                    style={{
                      background: '#fff5f5',
                      border: '1px solid #ffd6d6',
                      color: '#b42318',
                      borderRadius: 8,
                      padding: '10px 14px',
                      cursor: (delConfirm.trim().toUpperCase() === 'DELETE' && (!hasPasswordProvider || delPw)) && !delBusy ? 'pointer' : 'not-allowed',
                      fontWeight: 700
                    }}
                    title="Delete Account"
                  >
                    {delBusy ? 'Deleting…' : 'Delete My Account'}
                  </button>
                  <div className="hint" style={{ color: '#7a271a' }}>
                    This Cannot Be Undone.
                  </div>
                </div>

                {delMsg && (
                  <div className="span-2" style={{ color: /deleted|success|done/i.test(delMsg) ? 'green' : '#b00020' }}>
                    {delMsg}
                  </div>
                )}
              </form>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
