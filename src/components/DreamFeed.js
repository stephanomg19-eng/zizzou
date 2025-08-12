import React, { useEffect, useMemo, useRef, useState } from 'react';
import { db, auth } from '../firebase';
import {
  collection,
  query,
  orderBy,
  where,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc,
  deleteDoc,
  arrayUnion,
  arrayRemove,
  getCountFromServer,
  getDocs,
  writeBatch,
  limit as qLimit,
  startAfter,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import { Link } from 'react-router-dom';

/* ------------------- time-ago helpers ------------------- */
function toJsDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (v?.toDate) { try { return v.toDate(); } catch {} }
  if (typeof v.seconds === 'number') return new Date(v.seconds * 1000);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}
function formatTimeAgo(date, now = Date.now()) {
  if (!date) return '';
  const ms = now - date.getTime();
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  const w = Math.floor(d / 7);
  if (w < 5) return `${w}w ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  const y = Math.floor(d / 365);
  return `${y}y ago`;
}

/* ---------- AuthorBadge with avatar fallback ---------- */
function AuthorBadge({ dream, userCache, setUserCache }) {
  const authorUid = dream.userId;
  const authorEmail = dream.user;
  const stampedName = dream.authorDisplayName || '';
  const stampedPhoto = dream.authorPhotoURL || '';

  const [fallback, setFallback] = useState({ displayName: '', photoURL: '' });

  const defaultAvatar = (nameHint) => {
    const name = encodeURIComponent(nameHint || 'User');
    return `https://ui-avatars.com/api/?name=${name}&background=random&bold=true`;
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      if ((stampedName && stampedPhoto) || !authorUid) return;
      if (userCache[authorUid]) {
        if (alive) setFallback(userCache[authorUid]);
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'users', authorUid));
        if (snap.exists()) {
          const data = {
            displayName: snap.data().displayName || '',
            photoURL: snap.data().photoURL || '',
          };
          setUserCache((m) => ({ ...m, [authorUid]: data }));
          if (alive) setFallback(data);
        }
      } catch {}
    })();
    return () => { alive = false; };
  }, [authorUid, stampedName, stampedPhoto, userCache, setUserCache]);

  const authorName = stampedName || fallback.displayName || authorEmail || 'User';
  const resolvedPhoto = stampedPhoto || fallback.photoURL || defaultAvatar(authorName);

  const [imgSrc, setImgSrc] = useState(resolvedPhoto);
  useEffect(() => { setImgSrc(resolvedPhoto); }, [resolvedPhoto]);
  const onImgError = () => {
    const ph = defaultAvatar(authorName);
    if (imgSrc !== ph) setImgSrc(ph);
  };

  const profileLink = authorUid
    ? `/u/${authorUid}`
    : `/user/${encodeURIComponent(authorEmail || '')}`;

  return (
    <div className="flex items-center gap-2" style={{ marginBottom: 8 }}>
      <Link to={profileLink}>
        <img
          src={imgSrc}
          alt=""
          onError={onImgError}
          className="w-8 h-8 rounded-full"
          style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover' }}
          referrerPolicy="no-referrer"
        />
      </Link>
      <div className="flex flex-col">
        <Link to={profileLink} className="font-medium hover:underline">
          {authorName}
        </Link>
        {authorUid ? (
          <span className="text-xs text-gray-500">@{authorUid.slice(0, 6)}</span>
        ) : (
          <span className="text-xs text-gray-500">{authorEmail}</span>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------- Main Feed ---------------------------------- */
export default function DreamFeed({ externalQuery = '' }) {
  const PAGE_SIZE = 10;
  const COMMENTS_PAGE = 20;

  const [dreams, setDreams] = useState([]);
  const [lastDoc, setLastDoc] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [commentInputs, setCommentInputs] = useState({});
  const [openComments, setOpenComments] = useState({});
  const [commentsMap, setCommentsMap] = useState({});
  const [countsMap, setCountsMap] = useState({});
  const unsubsRef = useRef({}); // inline comments listeners

  const [userCache, setUserCache] = useState({});
  const [likePending, setLikePending] = useState({});

  const [editOpen, setEditOpen] = useState(false);
  const [editDraft, setEditDraft] = useState({ id: '', title: '', content: '', category: '' });
  const [deleteBusyId, setDeleteBusyId] = useState(null);

  // Modal state + pagination (top-level comments)
  const [modalDream, setModalDream] = useState(null);
  const [modalInput, setModalInput] = useState('');
  const [modalComments, setModalComments] = useState([]); // top-level only
  const [modalLast, setModalLast] = useState(null);
  const [modalHasMore, setModalHasMore] = useState(true);
  const [modalLoading, setModalLoading] = useState(false);

  // Replies state (one-level)
  const [repliesMap, setRepliesMap] = useState({});
  const [repliesOpen, setRepliesOpen] = useState({});
  const [repliesLoading, setRepliesLoading] = useState({});
  const [replyInputs, setReplyInputs] = useState({});
  const [replyCounts, setReplyCounts] = useState({});

  // Search (from Navbar only) + Category (server)
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  useEffect(() => { setRawQuery(externalQuery); }, [externalQuery]);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(rawQuery.trim().toLowerCase()), 250);
    return () => clearTimeout(t);
  }, [rawQuery]);

  // time-ago ticker
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const me = auth.currentUser?.uid;

  /* ---------- Categories ---------- */
  const [categories, setCategories] = useState(['All']);
  const [category, setCategory] = useState('All');
  useEffect(() => {
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'dreams'), orderBy('createdAt', 'desc'), qLimit(200)));
        const setCat = new Set();
        snap.docs.forEach((d) => {
          const c = (d.data().category || '').trim();
          if (c) setCat.add(c);
        });
        setCategories(['All', ...Array.from(setCat).sort((a, b) => a.localeCompare(b))]);
      } catch {
        setCategories(['All']);
      }
    })();
  }, []);

  /* ---------- Feed queries (server-side category + pagination) ---------- */
  const makeQuery = (cursor = null) => {
    const base = collection(db, 'dreams');
    const parts = [];
    if (category !== 'All') parts.push(where('category', '==', category));
    parts.push(orderBy('createdAt', 'desc'));
    if (cursor) return query(base, ...parts, startAfter(cursor), qLimit(PAGE_SIZE));
    return query(base, ...parts, qLimit(PAGE_SIZE));
  };

  const loadFirstPage = async () => {
    setInitialLoading(true);
    try {
      const snap = await getDocs(makeQuery(null));
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data(), __snap: d }));
      setDreams(rows);
      setLastDoc(snap.docs[snap.docs.length - 1] || null);
      setHasMore(snap.docs.length === PAGE_SIZE);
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
    } finally {
      setLoadingMore(false);
    }
  };

  // load on mount & when category changes
  useEffect(() => {
    setDreams([]);
    setLastDoc(null);
    setHasMore(true);
    setInitialLoading(true);
    loadFirstPage();
    return () => {
      Object.values(unsubsRef.current).forEach((fn) => fn && fn());
      unsubsRef.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  /* ---------- Client-side search over loaded page(s) ---------- */
  const filteredDreams = useMemo(() => {
    const qstr = debouncedQuery;
    if (!qstr) return dreams;
    return dreams.filter((d) => {
      const authorName = (d.authorDisplayName || '').toLowerCase();
      const email = (d.user || '').toLowerCase();
      const title = (d.title || '').toLowerCase();
      const content = (d.content || '').toLowerCase();
      const hay = `${title} ${content} ${authorName} ${email}`;
      return hay.includes(qstr);
    });
  }, [dreams, debouncedQuery]);

  /* ---------- Inline comments (real-time top-level only) ---------- */
  const ensureCommentsListener = async (dreamId) => {
    if (unsubsRef.current[dreamId]) return;
    const sub = collection(db, 'dreams', dreamId, 'comments');
    // top-level = parentId == null
    const qy = query(sub, where('parentId', '==', null), orderBy('createdAt', 'asc'));
    unsubsRef.current[dreamId] = onSnapshot(qy, async (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setCommentsMap((prev) => ({ ...prev, [dreamId]: rows }));
      // total comments (top + replies)
      const totalSnap = await getCountFromServer(collection(db, 'dreams', dreamId, 'comments'));
      setCountsMap((prev) => ({ ...prev, [dreamId]: totalSnap.data().count }));
    });
  };
  const toggleComments = async (dreamId) => {
    const newOpen = !openComments[dreamId];
    setOpenComments((prev) => ({ ...prev, [dreamId]: newOpen }));
    if (newOpen) await ensureCommentsListener(dreamId);
  };

  /* ---------- Likes (optimistic) ---------- */
  const handleLikeToggle = async (dream) => {
    const user = auth.currentUser;
    if (!user) return;

    const id = dream.id;
    const uid = user.uid;
    if (likePending[id]) return;

    // optimistic update
    setLikePending((p) => ({ ...p, [id]: true }));
    setDreams((prev) =>
      prev.map((d) => {
        if (d.id !== id) return d;
        const list = Array.isArray(d.likedByUid) ? d.likedByUid : [];
        const already = list.includes(uid);
        return { ...d, likedByUid: already ? list.filter((x) => x !== uid) : [...list, uid] };
      })
    );

    const ref = doc(db, 'dreams', id);
    try {
      if (!Array.isArray(dream.likedByUid)) {
        await setDoc(ref, { likedByUid: [] }, { merge: true });
      }
      const already = Array.isArray(dream.likedByUid) && dream.likedByUid.includes(uid);
      await updateDoc(ref, { likedByUid: already ? arrayRemove(uid) : arrayUnion(uid) });
    } catch (e) {
      // rollback on error
      setDreams((prev) =>
        prev.map((d) => {
          if (d.id !== id) return d;
          const list = Array.isArray(d.likedByUid) ? d.likedByUid : [];
          const currently = list.includes(uid);
          return { ...d, likedByUid: currently ? list.filter((x) => x !== uid) : [...list, uid] };
        })
      );
      alert(e.message || 'Failed to like/unlike');
    } finally {
      setLikePending((p) => {
        const { [id]: _drop, ...rest } = p;
        return rest;
      });
    }
  };

  /* ---------- Comments add/delete (supports replies) ---------- */
  const addCommentDoc = async (dreamId, text, parentId = null) => {
    const user = auth.currentUser;
    if (!user) return;
    const content = (text || '').trim();
    if (!content) return;

    const sub = collection(db, 'dreams', dreamId, 'comments');
    await addDoc(sub, {
      userId: user.uid,
      user: user.email || '',
      text: content,
      parentId: parentId || null,
      createdAt: serverTimestamp(),
    });
  };
  const handleAddComment = async (dreamId) => {
    try {
      await addCommentDoc(dreamId, commentInputs[dreamId], null);
      setCommentInputs((prev) => ({ ...prev, [dreamId]: '' }));
      setOpenComments((prev) => ({ ...prev, [dreamId]: true }));
      await ensureCommentsListener(dreamId);
    } catch (e) {
      alert(e.message || 'Failed to comment');
    }
  };
  const handleDeleteComment = async (dreamId, comment) => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      // If deleting a top-level comment, also delete its replies
      if (!comment.parentId) {
        const sub = collection(db, 'dreams', dreamId, 'comments');
        const replySnap = await getDocs(query(sub, where('parentId', '==', comment.id)));
        const batch = writeBatch(db);
        replySnap.docs.forEach((r) => batch.delete(r.ref));
        await batch.commit();
      }
      await deleteDoc(doc(db, 'dreams', dreamId, 'comments', comment.id));
    } catch (e) {
      alert(e.message || 'Failed to delete comment');
    }
  };

  /* ---------- Feed infinite scroll ---------- */
  const sentinelRef = useRef(null);
  const ioRef = useRef(null);
  const loadingGateRef = useRef(false);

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
        if (loadingGateRef.current) return;
        loadingGateRef.current = true;
        Promise.resolve().then(async () => {
          await loadMore();
          loadingGateRef.current = false;
        });
      },
      { root: null, rootMargin: '600px 0px 600px 0px', threshold: 0 }
    );
    ioRef.current.observe(sentinelRef.current);
    return () => {
      if (ioRef.current) ioRef.current.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, loadingMore, lastDoc, category]);

  /* ---------- Modal: paged top-level comments + infinite scroll ---------- */
  const modalSentinelRef = useRef(null);
  const modalIoRef = useRef(null);
  const modalGateRef = useRef(false);

  const openCommentsModal = async (dream) => {
    setModalDream(dream);
    setModalInput('');
    setModalComments([]);
    setModalLast(null);
    setModalHasMore(true);
    setModalLoading(true);
    setRepliesMap({});
    setRepliesOpen({});
    setReplyInputs({});
    setRepliesLoading({});
    setReplyCounts({});
    try {
      const sub = collection(db, 'dreams', dream.id, 'comments');
      // top-level only
      const qy = query(sub, where('parentId', '==', null), orderBy('createdAt', 'asc'), qLimit(COMMENTS_PAGE));
      const snap = await getDocs(qy);
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setModalComments(rows);
      setModalLast(snap.docs[snap.docs.length - 1] || null);
      // Update total count (top+replies)
      const totalSnap = await getCountFromServer(sub);
      setCountsMap((prev) => ({ ...prev, [dream.id]: totalSnap.data().count }));
      setModalHasMore(snap.docs.length === COMMENTS_PAGE);
    } finally {
      setModalLoading(false);
    }
  };

  const loadMoreModalComments = async () => {
    if (!modalDream || !modalHasMore || modalLoading || !modalLast) return;
    setModalLoading(true);
    try {
      const sub = collection(db, 'dreams', modalDream.id, 'comments');
      const qy = query(
        sub,
        where('parentId', '==', null),
        orderBy('createdAt', 'asc'),
        startAfter(modalLast),
        qLimit(COMMENTS_PAGE)
      );
      const snap = await getDocs(qy);
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setModalComments((prev) => [...prev, ...rows]);
      setModalLast(snap.docs[snap.docs.length - 1] || null);
      setModalHasMore(snap.docs.length === COMMENTS_PAGE);
    } finally {
      setModalLoading(false);
    }
  };

  // Hook up modal observer when modal is open
  useEffect(() => {
    if (!modalDream || !modalSentinelRef.current) return;
    if (modalIoRef.current) {
      modalIoRef.current.disconnect();
      modalIoRef.current = null;
    }
    modalIoRef.current = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry.isIntersecting) return;
        if (!modalHasMore || modalLoading || !modalLast) return;
        if (modalGateRef.current) return;
        modalGateRef.current = true;
        Promise.resolve().then(async () => {
          await loadMoreModalComments();
          modalGateRef.current = false;
        });
      },
      { root: null, rootMargin: '400px 0px 400px 0px', threshold: 0 }
    );
    modalIoRef.current.observe(modalSentinelRef.current);
    return () => {
      if (modalIoRef.current) modalIoRef.current.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalDream, modalHasMore, modalLoading, modalLast]);

  /* ---------- Replies (load on demand) ---------- */
  const toggleReplies = async (commentId) => {
    const open = !repliesOpen[commentId];
    setRepliesOpen((p) => ({ ...p, [commentId]: open }));
    if (!open) return;

    if (repliesMap[commentId]) return; // already fetched
    setRepliesLoading((p) => ({ ...p, [commentId]: true }));
    try {
      const sub = collection(db, 'dreams', modalDream.id, 'comments');
      const qy = query(sub, where('parentId', '==', commentId), orderBy('createdAt', 'asc'));
      const snap = await getDocs(qy);
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setRepliesMap((p) => ({ ...p, [commentId]: rows }));
      // set initial reply count
      const cSnap = await getCountFromServer(query(sub, where('parentId', '==', commentId)));
      setReplyCounts((p) => ({ ...p, [commentId]: cSnap.data().count }));
    } finally {
      setRepliesLoading((p) => ({ ...p, [commentId]: false }));
    }
  };

  const addReply = async (commentId) => {
    const text = (replyInputs[commentId] || '').trim();
    if (!text) return;
    await addCommentDoc(modalDream.id, text, commentId);
    setReplyInputs((p) => ({ ...p, [commentId]: '' }));
    // Refresh replies immediately
    const sub = collection(db, 'dreams', modalDream.id, 'comments');
    const qy = query(sub, where('parentId', '==', commentId), orderBy('createdAt', 'asc'));
    const snap = await getDocs(qy);
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    setRepliesMap((p) => ({ ...p, [commentId]: rows }));
    const cSnap = await getCountFromServer(query(sub, where('parentId', '==', commentId)));
    setReplyCounts((p) => ({ ...p, [commentId]: cSnap.data().count }));
    // also update total count
    const totalSnap = await getCountFromServer(collection(db, 'dreams', modalDream.id, 'comments'));
    setCountsMap((prev) => ({ ...prev, [modalDream.id]: totalSnap.data().count }));
  };

  /* ---------- Small helpers ---------- */
  const getCommentCount = (dream) => {
    const subCount = countsMap[dream.id] ?? 0;
    const legacy = Array.isArray(dream.comments) ? dream.comments.length : 0;
    return subCount + legacy;
  };

  return (
    <div className="container">
      <h2>🌍 Public Dream Feed</h2>

      {/* Filters strip (chips instead of dropdown) */}
      {categories.length > 1 && (
        <div className="filters">
          <div className="chips">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                className={`chip ${category === c ? 'is-active' : ''}`}
                onClick={() => setCategory(c)}
                title={c}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="filters__meta">
            {debouncedQuery ? <>Search: “{debouncedQuery}” • </> : null}
            Showing {filteredDreams.length} of {dreams.length} loaded • {hasMore ? 'More available (scroll)' : 'End of list'} • Category: {category}
          </div>
        </div>
      )}

      {filteredDreams.map((dream) => {
        const isOpen = !!openComments[dream.id];
        const createdAt = toJsDate(dream.createdAt);
        const timeAgo = createdAt ? formatTimeAgo(createdAt, nowTick) : '';
        const isMine = me && dream.userId === me;
        const liked = Array.isArray(dream.likedByUid) && auth.currentUser?.uid
          ? dream.likedByUid.includes(auth.currentUser.uid)
          : false;

        return (
          <div key={dream.id} className="card">
            <AuthorBadge dream={dream} userCache={userCache} setUserCache={setUserCache} />

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
              <h3 style={{ margin: 0 }}>{dream.title}</h3>
              <small style={{ color: '#777' }}>{timeAgo}</small>
            </div>
            <p>{dream.content}</p>
            <p><strong>🏷️ Category:</strong> {dream.category}</p>

            {/* Compact pill actions */}
            <div className="actions">
              <button
                type="button"
                className="action-btn"
                onClick={() => toggleComments(dream.id)}
                title={isOpen ? 'Hide comments' : 'Show comments'}
              >
                💬 {getCommentCount(dream)}
              </button>

              <button
                type="button"
                className="action-btn"
                onClick={() => openCommentsModal(dream)}
                title="Open full thread"
              >
                View all
              </button>

              <span className="action-btn" style={{ pointerEvents: 'none' }}>
                👍 {Array.isArray(dream.likedByUid) ? dream.likedByUid.length : 0}
              </span>

              {isMine && (
                <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
                  <button
                    type="button"
                    className="action-btn-ghost icon-left"
                    onClick={() => {
                      setEditDraft({
                        id: dream.id,
                        title: dream.title || '',
                        content: dream.content || '',
                        category: dream.category || '',
                      });
                      setEditOpen(true);
                    }}
                    title="Edit this post"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25z" fill="currentColor"/>
                      <path d="M20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" fill="currentColor"/>
                    </svg>
                    Edit
                  </button>

                  <button
                    type="button"
                    className="action-btn-danger icon-left"
                    onClick={async () => {
                      if (!window.confirm('Delete this post and all its comments?')) return;
                      setDeleteBusyId(dream.id);
                      try {
                        const sub = collection(db, 'dreams', dream.id, 'comments');
                        const snap = await getDocs(sub);
                        const batch = writeBatch(db);
                        snap.docs.forEach((c) => batch.delete(c.ref));
                        await batch.commit();
                        await deleteDoc(doc(db, 'dreams', dream.id));
                      } catch (e) {
                        alert(e.message || 'Failed to delete post');
                      } finally {
                        setDeleteBusyId(null);
                      }
                    }}
                    disabled={deleteBusyId === dream.id}
                    title="Delete this post"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M6 7h12l-1 14H7L6 7zm3-3h6l1 2H8l1-2z" fill="currentColor"/>
                    </svg>
                    {deleteBusyId === dream.id ? 'Deleting…' : 'Delete'}
                  </button>
                </div>
              )}
            </div>

            <button
              className="like-btn"
              onClick={() => handleLikeToggle(dream)}
              disabled={!!likePending[dream.id]}
            >
              {likePending[dream.id]
                ? '⏳…'
                : liked ? '💔 Unlike' : '❤️ Like'}
            </button>

            {isOpen && (
              <div style={{ marginTop: 10 }}>
                <h4>💬 Comments</h4>
                {(commentsMap[dream.id] || []).map((c) => {
                  const when = toJsDate(c.createdAt);
                  return (
                    <div key={c.id} style={{ marginBottom: 8 }}>
                      <p style={{ margin: 0 }}>
                        <strong>{c.userId ? `@${String(c.userId).slice(0, 6)}` : c.user}:</strong>{' '}
                        {c.text}{' '}
                        <span style={{ color: '#999', fontSize: 12 }}>
                          • {when ? formatTimeAgo(when, nowTick) : ''}
                        </span>
                      </p>
                    </div>
                  );
                })}

                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <input
                    type="text"
                    placeholder="Write a comment..."
                    value={commentInputs[dream.id] || ''}
                    onChange={(e) => setCommentInputs((p) => ({ ...p, [dream.id]: e.target.value }))}
                    className="input"
                    style={{ flex: 1 }}
                  />
                  <button className="button" onClick={() => handleAddComment(dream.id)}>
                    Comment
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {initialLoading && <div className="card"><p>Loading…</p></div>}
      {!initialLoading && filteredDreams.length === 0 && (
        <div className="card"><p>No posts match your search/filter.</p></div>
      )}

      {/* Feed infinite-scroll sentinel */}
      <div ref={sentinelRef} style={{ height: 1 }} />
      <div style={{ textAlign: 'center', color: '#777', padding: 8 }}>
        {loadingMore ? 'Loading more…' : hasMore ? 'Scroll to load more' : dreams.length ? 'You’ve reached the end.' : ''}
      </div>

      {/* ===== Edit Post Modal ===== */}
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
              <h3 style={{ margin: 0 }}>Edit post</h3>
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
                <button className="button" onClick={async () => {
                  const { id, title, content, category } = editDraft;
                  if (!id) return;
                  try {
                    await updateDoc(doc(db, 'dreams', id), {
                      title: title.trim(),
                      content: content.trim(),
                      category: category.trim(),
                    });
                    setEditOpen(false);
                  } catch (e) {
                    alert(e.message || 'Failed to save changes');
                  }
                }}>Save</button>
                <button className="button" onClick={() => setEditOpen(false)} type="button">
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== Comments Modal (paged top-level + replies) ===== */}
      {modalDream && (
        <div
          onClick={() => setModalDream(null)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 16, zIndex: 1000,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(780px, 94vw)', maxHeight: '90vh', overflow: 'auto',
              background: '#fff', borderRadius: 12, padding: 16,
              boxShadow: '0 10px 30px rgba(0,0,0,0.2)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>
                🧵 Comments ({getCommentCount(modalDream)})
                <span style={{ marginLeft: 8, color: '#777', fontSize: 14 }}>
                  {(() => {
                    const when = toJsDate(modalDream.createdAt);
                    return when ? `• ${formatTimeAgo(when, nowTick)}` : '';
                  })()}
                </span>
              </h3>
              <button
                onClick={() => setModalDream(null)}
                style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', lineHeight: 1 }}
                aria-label="Close"
                title="Close"
              >
                ×
              </button>
            </div>

            <div style={{ marginTop: 8, padding: 12, border: '1px solid #eee', borderRadius: 8 }}>
              <div style={{ fontWeight: 600 }}>{modalDream.title}</div>
              <div style={{ color: '#555', marginTop: 4 }}>{modalDream.content}</div>
            </div>

            <div style={{ marginTop: 12 }}>
              {modalComments.length === 0 && !modalLoading && <p>No comments yet.</p>}

              {modalComments.map((c) => {
                const when = toJsDate(c.createdAt);
                const mine = c.userId === me || modalDream.userId === me;
                const rc = replyCounts[c.id] ?? 0;

                return (
                  <div key={c.id} style={{ marginBottom: 12, paddingBottom: 8, borderBottom: '1px solid #f2f2f2' }}>
                    <p style={{ margin: 0 }}>
                      <strong>{c.userId ? `@${String(c.userId).slice(0, 6)}` : c.user}:</strong>{' '}
                      {c.text}{' '}
                      <span style={{ color: '#999', fontSize: 12 }}>
                        • {when ? formatTimeAgo(when, nowTick) : ''}
                      </span>
                    </p>

                    <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                      <button
                        type="button"
                        onClick={async () => { await toggleReplies(c.id); }}
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textDecoration: 'underline', fontSize: 13 }}
                        title="Show/Hide replies"
                      >
                        {repliesOpen[c.id]
                          ? `Hide replies`
                          : `View replies${rc ? ` (${rc})` : ''}`}
                      </button>

                      <button
                        type="button"
                        onClick={() => setReplyInputs((p) => ({ ...p, [c.id]: p[c.id] || '' }))}
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textDecoration: 'underline', fontSize: 13 }}
                        title="Write a reply"
                      >
                        Reply
                      </button>

                      {mine && (
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(modalDream.id, c)}
                          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#c00', fontSize: 13 }}
                          title="Delete"
                        >
                          Delete
                        </button>
                      )}
                    </div>

                    {/* Replies */}
                    {replyInputs[c.id] !== undefined && (
                      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                        <input
                          type="text"
                          placeholder="Write a reply…"
                          value={replyInputs[c.id] || ''}
                          onChange={(e) => setReplyInputs((p) => ({ ...p, [c.id]: e.target.value }))}
                          style={{ flex: 1, padding: 8, borderRadius: 8, border: '1px solid #ddd' }}
                        />
                        <button
                          className="button"
                          onClick={() => addReply(c.id)}
                          disabled={!replyInputs[c.id]?.trim()}
                        >
                          Send
                        </button>
                      </div>
                    )}

                    {repliesOpen[c.id] && (
                      <div style={{ marginTop: 8, paddingLeft: 16 }}>
                        {repliesLoading[c.id] && <p style={{ color: '#777' }}>Loading replies…</p>}
                        {(repliesMap[c.id] || []).map((r) => {
                          const rWhen = toJsDate(r.createdAt);
                          const rMine = r.userId === me || modalDream.userId === me;
                          return (
                            <div key={r.id} style={{ marginBottom: 6 }}>
                              <p style={{ margin: 0 }}>
                                <strong>{r.userId ? `@${String(r.userId).slice(0, 6)}` : r.user}:</strong>{' '}
                                {r.text}{' '}
                                <span style={{ color: '#999', fontSize: 12 }}>
                                  • {rWhen ? formatTimeAgo(rWhen, nowTick) : ''}
                                </span>
                              </p>
                              {rMine && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(modalDream.id, r)}
                                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#c00', fontSize: 12 }}
                                  title="Delete reply"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          );
                        })}
                        {(repliesMap[c.id] || []).length === 0 && !repliesLoading[c.id] && (
                          <p style={{ color: '#777', fontSize: 13 }}>No replies yet.</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* modal infinite-scroll sentinel */}
              <div ref={modalSentinelRef} style={{ height: 1 }} />
              <div style={{ textAlign: 'center', color: '#777', padding: 8 }}>
                {modalLoading ? 'Loading…' : modalHasMore ? 'Scroll to load more' : modalComments.length ? 'End of thread.' : ''}
              </div>
            </div>

            {/* New top-level comment in modal */}
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <input
                type="text"
                placeholder="Write a comment…"
                value={modalInput}
                onChange={(e) => setModalInput(e.target.value)}
                style={{ flex: 1, padding: 10, borderRadius: 8, border: '1px solid #ddd' }}
              />
              <button
                onClick={async () => {
                  await addCommentDoc(modalDream.id, modalInput, null);
                  setModalInput('');
                  await openCommentsModal(modalDream); // refresh first page
                }}
                className="button"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
