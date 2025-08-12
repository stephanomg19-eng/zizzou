import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { auth, db } from '../firebase';
import {
  doc,
  getDoc,
  updateDoc,
  collection,
  query,
  where,
  getDocs,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';

const UserProfile = () => {
  const { email } = useParams(); // email in URL
  const currentUserEmail = auth.currentUser?.email;
  const [userData, setUserData] = useState(null);
  const [dreams, setDreams] = useState([]);

  const isMe = currentUserEmail === email;

  const fetchUserData = async () => {
    const userRef = doc(db, 'users', email);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      setUserData(userSnap.data());
    }
  };

  const fetchUserDreams = async () => {
    const q = query(collection(db, 'dreams'), where('user', '==', email));
    const snapshot = await getDocs(q);
    const dreamsList = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));
    setDreams(dreamsList);
  };

  const handleFollowToggle = async () => {
    if (!currentUserEmail) return;

    const targetRef = doc(db, 'users', email);
    const currentRef = doc(db, 'users', currentUserEmail);

    const [targetSnap, currentSnap] = await Promise.all([
      getDoc(targetRef),
      getDoc(currentRef),
    ]);

    if (!targetSnap.exists() || !currentSnap.exists()) return;

    const target = targetSnap.data();
    const current = currentSnap.data();

    const isFollowing = current.following?.includes(email);

    await updateDoc(currentRef, {
      following: isFollowing
        ? arrayRemove(email)
        : arrayUnion(email),
    });

    await updateDoc(targetRef, {
      followers: isFollowing
        ? arrayRemove(currentUserEmail)
        : arrayUnion(currentUserEmail),
    });

    fetchUserData(); // refresh after follow change
  };

  useEffect(() => {
    fetchUserData();
    fetchUserDreams();
  }, [email]);

  const isFollowing = userData?.followers?.includes(currentUserEmail);

  return (
    <div className="container">
      <h2>👤 Profile: {email}</h2>

      {!isMe && (
        <button className="button" onClick={handleFollowToggle}>
          {isFollowing ? 'Unfollow' : 'Follow'}
        </button>
      )}

      <p>👥 Followers: {userData?.followers?.length || 0}</p>
      <p>🚶 Following: {userData?.following?.length || 0}</p>

      <h3>🧠 Dreams by {email}</h3>
      {dreams.length === 0 && <p>No dreams yet.</p>}
      {dreams.map((dream) => (
        <div key={dream.id} className="card">
          <h4>{dream.title}</h4>
          <p>{dream.content}</p>
          <small>🏷️ {dream.category}</small>
        </div>
      ))}
    </div>
  );
};

export default UserProfile;
