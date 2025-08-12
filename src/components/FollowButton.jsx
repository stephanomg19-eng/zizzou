// src/components/FollowButton.jsx
import React, { useEffect, useState } from 'react';
import { auth, db } from '../firebase';
import {
  doc,
  setDoc,
  deleteDoc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  collection,
} from 'firebase/firestore';

export default function FollowButton({ targetUid }) {
  const myUid = auth.currentUser?.uid || null;

  const [isMe, setIsMe] = useState(false);
  const [isFollowing, setIsFollowing] = useState(false);
  const [busy, setBusy] = useState(true);
  const [followers, setFollowers] = useState(0);

  // Always call hooks unconditionally
  useEffect(() => {
    let unsub1 = () => {};
    let unsub2 = () => {};

    // reset
    setBusy(true);
    setIsMe(false);
    setIsFollowing(false);

    // if we don’t have both IDs, just stop here
    if (!targetUid || !myUid) {
      setBusy(false);
      return () => {};
    }

    setIsMe(myUid === targetUid);

    // live: do I follow them?
    const followDocRef = doc(db, 'users', myUid, 'following', targetUid);
    unsub1 = onSnapshot(followDocRef, (snap) => {
      setIsFollowing(snap.exists());
      setBusy(false);
    });

    // live followers count
    const followersCol = collection(db, 'users', targetUid, 'followers');
    unsub2 = onSnapshot(followersCol, (snap) => setFollowers(snap.size));

    return () => {
      unsub1();
      unsub2();
    };
  }, [myUid, targetUid]);

  const toggleFollow = async () => {
    if (!myUid) return alert('Please log in to follow users.');
    if (isMe || busy) return;

    setBusy(true);
    try {
      if (isFollowing) {
        // UNFOLLOW
        await Promise.all([
          deleteDoc(doc(db, 'users', myUid, 'following', targetUid)),
          deleteDoc(doc(db, 'users', targetUid, 'followers', myUid)),
        ]);
      } else {
        // FOLLOW
        await Promise.all([
          setDoc(doc(db, 'users', myUid, 'following', targetUid), { createdAt: serverTimestamp() }),
          setDoc(doc(db, 'users', targetUid, 'followers', myUid), { createdAt: serverTimestamp() }),
        ]);
      }
    } catch (e) {
      console.error('Follow toggle failed:', e);
      alert(e?.message || 'Failed to update follow state.');
    } finally {
      setBusy(false);
    }
  };

  // Early exits (AFTER hooks)
  if (!targetUid || !myUid) return null;
  if (isMe) return <span className="chip" title="This is your profile">You</span>;

  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <button
        onClick={toggleFollow}
        disabled={busy}
        className="btn btn-brand"
        title={isFollowing ? 'Unfollow' : 'Follow'}
        style={{ minWidth: 120 }}
      >
        {busy ? 'Please Wait…' : isFollowing ? 'Unfollow' : 'Follow'}
      </button>
      <span className="chip" title="Follower count">
        Followers: <strong>{followers}</strong>
      </span>
    </div>
  );
}
