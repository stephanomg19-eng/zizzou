import React, { useEffect, useState } from 'react';
import { db, auth } from '../firebase';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { Link } from 'react-router-dom';

export default function FollowingFeed() {
  const [dreams, setDreams] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsub = () => {};
    (async () => {
      const me = auth.currentUser;
      if (!me) return;

      // Load who I follow (limit to 10 for the 'in' query)
      const snap = await getDocs(collection(db, 'users', me.uid, 'following'));
      const ids = snap.docs.map((d) => d.id).slice(0, 10);

      if (ids.length === 0) {
        setDreams([]);
        setLoading(false);
        return;
      }

      const qy = query(
        collection(db, 'dreams'),
        where('userId', 'in', ids),
        orderBy('createdAt', 'desc')
      );

      unsub = onSnapshot(qy, (s) => {
        setDreams(s.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      });
    })();

    return () => unsub();
  }, []);

  if (loading) return <div className="container"><p>Loading…</p></div>;

  return (
    <div className="container">
      <h2>📰 Following Feed</h2>
      {dreams.length === 0 && <p>No posts from people you follow yet.</p>}
      {dreams.map((d) => (
        <div key={d.id} className="card">
          <div style={{ marginBottom: 6 }}>
            <Link to={d.userId ? `/u/${d.userId}` : `/user/${encodeURIComponent(d.user || '')}`}>
              {d.authorDisplayName || d.user || 'User'}
            </Link>
          </div>
          <h4 style={{ margin: '6px 0' }}>{d.title}</h4>
          <p>{d.content}</p>
          <div style={{ color: '#666', fontSize: 12 }}>🏷️ {d.category}</div>
        </div>
      ))}
    </div>
  );
}
