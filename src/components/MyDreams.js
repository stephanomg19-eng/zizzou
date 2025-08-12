// src/components/MyDreams.js
import React, { useEffect, useRef, useState } from 'react';
import { db, auth } from '../firebase';
import {
  collection,
  query,
  where,
  orderBy,
  getDocs,
  startAfter,
  limit as qLimit,
  getCountFromServer,
  writeBatch,
  deleteDoc,
  doc,
  updateDoc,
} from 'firebase/firestore';

/* --- helpers --- */
function toJsDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (v?.toDate) { try { return v.toDate(); } catch {} }
  if (typeof v.seconds === 'number') return new Date(v.seconds * 1000);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}
function formatAbsDate(d) {
  if (!d) return '';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
function sentenceCase(s) {
  if (!s) return '';
  const t = String(s).trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

export default function MyDreams() {
  const uid = auth.currentUser?.uid || null;
  const PAGE_SIZE = 10;

  const [dreams, setDreams] = useState([]);
  const [counts, setCounts] = useState({});
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [lastDoc, setLastDoc] = useState(null);
  const [hasMore, setHasMore] = useState(true);

  const [editOpen, setEditOpen] = useState(false);
  const [editDraft, setEditDraft] = useState({ id: '', title: '', content: '', category: '' });
  const [deleteBusyId, setDeleteBusyId] = useState(null);

  const makeQuery = (cursor = null) => {
    if (!uid) return null;
    const base = collection(db, 'dreams');
    const parts = [where('userId', '==', uid), orderBy('createdAt', 'desc')];
    if (cursor) return query(base, ...parts, startAfter(cursor), qLimit(PAGE_SIZE));
    return query(base, ...parts, qLimit(PAGE_SIZE));
  };

  const refreshCounts = async (rows) => {
    const updates = {};
    await Promise.all(
      rows.map(async (r) => {
        try {
          const sub = collection(db, 'dreams', r.id, 'comments');
          const c = await getCountFromServer(sub);
          updates[r.id] = c.data().count;
        } catch {
          updates[r.id] = 0;
        }
      })
    );
    setCounts((prev) => ({ ...prev, ...updates }));
  };

  const loadFirst = async () => {
    if (!uid) return;
    setInitialLoading(true);
    try {
      const snap = await getDocs(makeQuery(null));
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data(), __snap: d }));
      setDreams(rows);
      setLastDoc(snap.docs[snap.docs.length - 1] || null);
      setHasMore(snap.docs.length === PAGE_SIZE);
      await refreshCounts(rows);
    } catch (e) {
      console.error('MyDreams: first load failed', e);
      alert(e.message || 'Failed to load your posts.');
      setDreams([]);
      setHasMore(false);
    } finally {
      setInitialLoading(false);
    }
  };

  const loadMore = async () => {
    if (!hasMore || loadingMore || !lastDoc) return;
    setLoadingMore(true);
    try {
      const snap = await getDocs(makeQuery(lastDoc));
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data(), __snap: d }));
      setDreams((prev) => [...prev, ...rows]);
      setLastDoc(snap.docs[snap.docs.length - 1] || null);
      setHasMore(snap.docs.length === PAGE_SIZE);
      await refreshCounts(rows);
    } catch (e) {
      console.error('MyDreams: load more failed', e);
      alert(e.message || 'Failed to load more.');
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    setDreams([]);
    setCounts({});
    setLastDoc(null);
    setHasMore(true);
    setInitialLoading(true);
    if (uid) loadFirst();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const totalComments = (d) => (counts[d.id] ?? 0) + (Array.isArray(d.comments) ? d.comments.length : 0);

  // Infinite scroll sentinel
  const sentinelRef = useRef(null);
  const ioRef = useRef(null);
  const gate = useRef(false);

  useEffect(() => {
    if (!sentinelRef.current) return;
    if (ioRef.current) {
      ioRef.current.disconnect();
      ioRef.current = null;
    }
    ioRef.current = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry.isIntersecting) return;
        if (!hasMore || loadingMore || !lastDoc) return;
        if (gate.current) return;
        gate.current = true;
        Promise.resolve().then(async () => {
          await loadMore();
          gate.current = false;
        });
      },
      { root: null, rootMargin: '600px 0px 600px 0px', threshold: 0 }
    );
    ioRef.current.observe(sentinelRef.current);
    return () => {
      if (ioRef.current) ioRef.current.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, loadingMore, lastDoc]);

  return (
    <div className="container" style={{ maxWidth: 820, margin: '24px auto 40px' }}>
      <h2 style={{ marginTop: 0, marginBottom: 12 }}>🧠 My Dreams</h2>

      {initialLoading && <div className="loader" />}

      {!initialLoading && dreams.length === 0 && (
        <div className="empty">
          <span className="emoji">💤</span>
          You haven’t posted any dreams yet.
          <div className="actions" style={{ justifyContent: 'center' }}>
            <a className="button" href="/post">Post Your First Dream</a>
          </div>
        </div>
      )}

      {dreams.map((d) => {
        const created = toJsDate(d.createdAt);
        const abs = formatAbsDate(created);
        const likeCount = Array.isArray(d.likedByUid) ? d.likedByUid.length : 0;

        const rawTitle = d.title || 'untitled dream';
        const displayTitle = sentenceCase(rawTitle);

        return (
          <article key={d.id} className="card dream-card">
            <header className="dream-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
              <h3 className="dream-title" title={displayTitle} style={{ margin: 0 }}>
                {displayTitle}
              </h3>
              <div className="dream-date" title={abs} style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#666', fontSize: 13 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M7 2a1 1 0 0 0-1 1v1H5a3 3 0 0 0-3 3v1h20V7a3 3 0 0 0-3-3h-1V3a1 1 0 1 0-2 0v1H8V3a1 1 0 0 0-1-1Zm15 8H2v9a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3v-9ZM6 14h4v4H6v-4Z"
                    fill="currentColor"
                  />
                </svg>
                <span>{abs}</span>
              </div>
            </header>

            <div className="dream-body" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, marginTop: 8 }}>
              {d.content}
            </div>

            <div className="dream-meta" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <span className="chip">👍 {likeCount}</span>
              <span className="chip">💬 {totalComments(d)}</span>
              {Boolean(d.category) && <span className="chip">🏷️ {d.category}</span>}
            </div>

            <footer className="dream-actions" style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button
                className="action-btn-ghost icon-left"
                title="Edit"
                onClick={() => {
                  setEditDraft({
                    id: d.id,
                    title: d.title || '',
                    content: d.content || '',
                    category: d.category || '',
                  });
                  setEditOpen(true);
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25z" fill="currentColor"/>
                  <path d="M20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" fill="currentColor"/>
                </svg>
                Edit
              </button>

              <button
                className="action-btn-danger icon-left"
                title="Delete"
                disabled={deleteBusyId === d.id}
                onClick={async () => {
                  if (!window.confirm('Delete this post and all its comments?')) return;
                  setDeleteBusyId(d.id);
                  try {
                    // delete comments subcollection (batched)
                    const commentsSnap = await getDocs(collection(db, 'dreams', d.id, 'comments'));
                    const toDelete = [];
                    commentsSnap.forEach((c) => toDelete.push(c.ref));
                    while (toDelete.length) {
                      const chunk = toDelete.splice(0, 400);
                      const batch = writeBatch(db);
                      chunk.forEach((refDoc) => batch.delete(refDoc));
                      await batch.commit();
                    }
                    // delete the dream itself
                    await deleteDoc(doc(db, 'dreams', d.id));
                    setDreams((prev) => prev.filter((x) => x.id !== d.id));
                  } catch (e) {
                    alert(e.message || 'Failed to delete');
                  } finally {
                    setDeleteBusyId(null);
                  }
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 7h12l-1 14H7L6 7zm3-3h6l1 2H8l1-2z" fill="currentColor"/>
                </svg>
                {deleteBusyId === d.id ? 'Deleting…' : 'Delete'}
              </button>
            </footer>
          </article>
        );
      })}

      <div ref={sentinelRef} style={{ height: 1 }} />
      {dreams.length > 0 && (
        <div style={{ textAlign: 'center', color: '#777', padding: 8 }}>
          {loadingMore ? 'Loading More…' : hasMore ? 'Scroll To Load More' : 'End Of List.'}
        </div>
      )}

      {editOpen && (
        <div
          onClick={() => setEditOpen(false)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 16, zIndex: 1000,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(640px, 94vw)', maxHeight: '90vh', overflow: 'auto',
              background: '#fff', borderRadius: 12, padding: 16,
              boxShadow: '0 10px 30px rgba(0,0,0,0.2)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Edit Post</h3>
              <button
                onClick={() => setEditOpen(false)}
                style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', lineHeight: 1 }}
                aria-label="Close"
                title="Close"
              >
                ×
              </button>
            </div>

            <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
              <input
                type="text"
                placeholder="Title"
                value={editDraft.title}
                onChange={(e) => setEditDraft((p) => ({ ...p, title: e.target.value }))}
              />
              <textarea
                placeholder="Content"
                value={editDraft.content}
                onChange={(e) => setEditDraft((p) => ({ ...p, content: e.target.value }))}
                rows={5}
              />
              <input
                type="text"
                placeholder="Category"
                value={editDraft.category}
                onChange={(e) => setEditDraft((p) => ({ ...p, category: e.target.value }))}
              />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button
                  className="button"
                  onClick={async () => {
                    const { id, title, content, category } = editDraft;
                    if (!id) return;
                    try {
                      await updateDoc(doc(db, 'dreams', id), {
                        title: (title || '').trim(),
                        content: (content || '').trim(),
                        category: (category || 'Uncategorized').trim(),
                      });
                      setDreams((prev) =>
                        prev.map((x) => (x.id === id ? { ...x, title, content, category } : x))
                      );
                      setEditOpen(false);
                    } catch (e) {
                      alert(e.message || 'Failed to save changes');
                    }
                  }}
                >
                  Save
                </button>
                <button className="action-btn-ghost" onClick={() => setEditOpen(false)} type="button">
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
