// src/services/follow.js
import { db } from '../firebase';
import { doc, getDoc, writeBatch, serverTimestamp } from 'firebase/firestore';

/**
 * Toggle follow/unfollow between currentUid and targetUid.
 * Writes both sides using a batch:
 *  - users/{current}/following/{target}
 *  - users/{target}/followers/{current}
 */
export async function toggleFollow(currentUid, targetUid) {
  if (!currentUid || !targetUid) throw new Error('Missing UIDs');
  if (currentUid === targetUid) throw new Error('Cannot follow yourself');

  const followingRef = doc(db, 'users', currentUid, 'following', targetUid);
  const followerRef  = doc(db, 'users', targetUid, 'followers', currentUid);

  const already = (await getDoc(followingRef)).exists();
  const batch = writeBatch(db);

  if (already) {
    batch.delete(followingRef);
    batch.delete(followerRef);
  } else {
    const payload = { createdAt: serverTimestamp() };
    batch.set(followingRef, payload);
    batch.set(followerRef, payload);
  }

  await batch.commit();
}
