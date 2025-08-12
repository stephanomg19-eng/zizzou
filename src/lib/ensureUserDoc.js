// src/lib/ensureUserDoc.js
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

/** Ensure /users/{uid} exists with core fields read by PublicProfile */
export async function ensureUserDoc(u) {
  if (!u?.uid) return;
  const ref = doc(db, 'users', u.uid);
  const snap = await getDoc(ref);

  const base = {
    displayName: u.displayName || '',
    email: u.email || '',
    photoURL: u.photoURL || '',
  };

  if (!snap.exists()) {
    await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    return;
  }

  const cur = snap.data() || {};
  const patch = {};
  if (!cur.displayName && base.displayName) patch.displayName = base.displayName;
  if (!cur.email && base.email) patch.email = base.email;
  if (!cur.photoURL && base.photoURL) patch.photoURL = base.photoURL;

  if (Object.keys(patch).length) {
    patch.updatedAt = serverTimestamp();
    await setDoc(ref, patch, { merge: true });
  }
}
