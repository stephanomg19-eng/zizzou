// src/pages/BackfillAuthorStamp.js
import React, { useState } from 'react';
import { auth, db } from '../firebase';
import {
  collection,
  query,
  where,
  limit,
  getDocs,
  writeBatch,
  doc,
} from 'firebase/firestore';

export default function BackfillAuthorStamp() {
  const [log, setLog] = useState([]);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);

  const append = (msg) => setLog((l) => [...l, msg]);

  const run = async () => {
    const u = auth.currentUser;
    if (!u) return alert('Please log in first.');

    setRunning(true);
    setDone(false);
    setLog([]);

    try {
      let totalUpdated = 0;

      // We’ll do multiple passes to avoid loading everything at once.
      // Each pass updates up to 400 docs (Firestore batch limit).
      for (let pass = 1; pass <= 10; pass++) {
        // Fetch up to 400 dreams owned by me that are missing either stamp
        const qy = query(
          collection(db, 'dreams'),
          where('userId', '==', u.uid),
          limit(400)
        );
        const snap = await getDocs(qy);

        // Filter only those missing stamp fields
        const toFix = snap.docs.filter((d) => {
          const x = d.data();
          return !x.authorDisplayName || !x.authorPhotoURL;
        });

        if (toFix.length === 0) {
          append(`Pass ${pass}: nothing left to fix.`);
          break;
        }

        const batch = writeBatch(db);
        toFix.forEach((d) => {
          batch.update(doc(db, 'dreams', d.id), {
            authorDisplayName: u.displayName || '',
            authorPhotoURL: u.photoURL || '',
          });
        });
        await batch.commit();

        totalUpdated += toFix.length;
        append(`Pass ${pass}: updated ${toFix.length} dream(s).`);

        // If we fetched less than the limit, probably done.
        if (snap.size < 400) break;
      }

      append(`✅ Finished. Total updated: ${totalUpdated}`);
      setDone(true);
    } catch (e) {
      console.error(e);
      append(`❌ Error: ${e.message || String(e)}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="container">
      <h2>Backfill Author Stamps</h2>
      <p>
        This stamps <code>authorDisplayName</code> and <code>authorPhotoURL</code> onto your existing dreams so avatars show without extra reads.
      </p>
      <button className="button" disabled={running} onClick={run}>
        {running ? 'Running…' : 'Run backfill for my posts'}
      </button>
      {done && <p>Done! You can refresh your feed now.</p>}

      <div style={{ marginTop: 12 }}>
        {log.map((l, i) => (
          <div key={i} style={{ fontFamily: 'monospace' }}>
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}
