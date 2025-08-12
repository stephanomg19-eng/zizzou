// src/pages/PublicProfile.jsx
import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { db, auth } from '../firebase';
import {
  doc,
  getDoc,
  collection,
  query,
  where,
  orderBy,
  getDocs,
  startAfter,
  limit as qLimit,
  onSnapshot,
  updateDoc,
  arrayUnion,
  arrayRemove,
  addDoc,
  serverTimestamp,
  deleteDoc,
} from 'firebase/firestore';
import FollowButton from '../components/FollowButton';

/* ---------- helpers ---------- */
function toJsDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (v?.toDate) { try { return v.toDate(); } catch {} }
  if (typeof v?.seconds === 'number') return new Date(v.seconds * 1000);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}
function timeAgo(date, now = Date.now()) {
  if (!date) return '';
  const s = Math.max(0, Math.floor((now - date.getTime()) / 1000));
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
const titleCase = (s = '') =>
  s.replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());
const defaultAvatar = (nameHint) =>
  `https://ui-avatars.com/api/?name=${encodeURIComponent(nameHint || 'User')}&background=random&bold=true`;

/* ---------- category tint helpers ---------- */
function hashHue(str = '') {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h % 360;
}
function catStyle(cat = 'Uncategorized') {
  const hue = hashHue(cat);
  return {
    background: `hsl(${hue} 70% 95%)`,
    color: `hsl(${hue} 60% 18%)`,
    borderColor: `hsl(${hue} 50% 85%)`,
  };
}

/* ---------- Comments (dreams/{postId}/comments) ---------- */
function CommentsSection({ postId, onCount }) {
  const user = auth.currentUser;
  const [items, setItems] = useState([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const qy = query(collection(db, 'dreams', postId, 'comments'), orderBy('createdAt', 'asc'));
    const unsub = onSnapshot(qy, (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setItems(rows);
      onCount?.(rows.length);
    });
    return () => unsub();
  }, [postId, onCount]);

  const submit = async (e) => {
    e?.preventDefault?.();
    if (!user) return alert('Please log in to comment.');
    const val = text.trim();
    if (!val) return;

    setSending(true);
    try {
      await addDoc(collection(db, 'dreams', postId, 'comments'), {
        uid: user.uid,
        displayName: user.displayName || user.email || 'User',
        photoURL: user.photoURL || '',
        text: val,
        createdAt: serverTimestamp(),
      });
      setText('');
      setOpen(true);
    } catch (err) {
      alert(err?.message || 'Failed to add comment');
    } finally {
      setSending(false);
    }
  };

  const remove = async (c) => {
    if (!user || user.uid !== c.uid) return;
    const ok = typeof window !== 'undefined' && window.confirm('Delete this comment?');
    if (!ok) return;
    try {
      await deleteDoc(doc(db, 'dreams', postId, 'comments', c.id));
    } catch (err) {
      alert(err?.message || 'Failed to delete comment');
    }
  };

  return (
    <div className="pp-comments">
      <button className="pp-cToggle" onClick={() => setOpen((v) => !v)}>
        💬 {items.length} {items.length === 1 ? 'Comment' : 'Comments'}
        <span className={`pp-cChevron ${open ? 'is-open' : ''}`}>▾</span>
      </button>

      {open && (
        <>
          <form className="pp-cform" onSubmit={submit}>
            <input
              className="pp-cinput"
              type="text"
              placeholder={user ? 'Write a comment…' : 'Log in to comment'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={sending || !user}
              maxLength={400}
            />
            <button className="pp-cbtn" disabled={sending || !user || !text.trim()}>
              {sending ? 'Posting…' : 'Post'}
            </button>
          </form>

          <div className="pp-clist">
            {items.map((c) => {
              const when = toJsDate(c.createdAt);
              const initial = (c.displayName || 'U').slice(0, 1).toUpperCase();
              return (
                <div key={c.id} className="pp-comment">
                  <div className="pp-cavatar" title={c.displayName}>{initial}</div>
                  <div className="pp-cbody">
                    <div className="pp-cmeta">
                      <span className="pp-cname">{c.displayName || 'User'}</span>
                      {when && <span className="pp-csep">•</span>}
                      {when && <time className="pp-ctime" title={when.toLocaleString()}>{timeAgo(when)}</time>}
                      {user?.uid === c.uid && (
                        <>
                          <span className="pp-csep">•</span>
                          <button type="button" className="pp-cdel" onClick={() => remove(c)}>Delete</button>
                        </>
                      )}
                    </div>
                    <div className="pp-ctext">{c.text}</div>
                  </div>
                </div>
              );
            })}
            {!items.length && <div className="pp-cempty">Be the first to comment.</div>}
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Post card ---------- */
function PostCard({ post, display, handle, isMe, liked, likeBusy, onToggleLike }) {
  const when = toJsDate(post.createdAt);
  const content = post.content || '';
  const category = post.category || 'Uncategorized';

  // common image fields
  const imgUrl = post.imageUrl || post.image || post.thumbnailUrl || null;
  const [showImg, setShowImg] = useState(Boolean(imgUrl));

  const [expanded, setExpanded] = useState(false);
  const tooLong = content.length > 260 || content.split('\n').length > 6;

  const [cCount, setCCount] = useState(0);

  return (
    <article className="pp-card card">
      {/* header */}
      <div className="pp-head">
        <div className="pp-avatar">{(display || 'U').slice(0, 1).toUpperCase()}</div>
        <div>
          <h4 className="pp-title">{titleCase(post.title || '')}</h4>
          <div className="pp-meta">
            <span>{handle}</span>
            {when && <><span>•</span><time title={when.toLocaleString()}>{timeAgo(when)}</time></>}
            <span>•</span>
            <span className="pp-cat" style={catStyle(category)}>{category}</span>
            {isMe && <><span>•</span><span className="pp-you">You</span></>}
          </div>
        </div>
      </div>

      {/* thumbnail */}
      {showImg && imgUrl && (
        <figure className="pp-thumb">
          <img
            src={imgUrl}
            alt={`${titleCase(post.title || 'Dream')} image`}
            loading="lazy"
            onError={() => setShowImg(false)}
            referrerPolicy="no-referrer"
          />
        </figure>
      )}

      {/* body */}
      <div className={`pp-body ${!expanded && tooLong ? 'pp-clamp' : ''}`}>
        {content}
      </div>

      {tooLong && (
        <button className="pp-readmore" onClick={() => setExpanded(v => !v)}>
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}

      {/* footer */}
      <div className="pp-footer">
        <button
          className={`like-btn${liked ? ' is-liked' : ''}`}
          onClick={onToggleLike}
          disabled={likeBusy}
          aria-pressed={liked}
        >
          {likeBusy ? '⏳…' : liked ? '💔 Unlike' : '❤️ Like'}
        </button>
        <div className="chip">👍 {Array.isArray(post.likedByUid) ? post.likedByUid.length : 0}</div>
        <div className="chip">🏷️ {category}</div>
        <div className="chip">💬 {cCount}</div>
        {isMe && <div className="chip">You</div>}
      </div>

      {/* comments */}
      <CommentsSection postId={post.id} onCount={setCCount} />
    </article>
  );
}

/* ---------- page component ---------- */
export default function PublicProfile() {
  const { uid } = useParams();
  const me = auth.currentUser?.uid;

  // header/profile
  const [profile, setProfile] = useState(null);
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [loadingHeader, setLoadingHeader] = useState(true);

  // posts (infinite scroll)
  const PAGE_SIZE = 10;
  const [posts, setPosts] = useState([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [lastDoc, setLastDoc] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  // likes (optimistic)
  const [likePending, setLikePending] = useState({});

  // ticker for time-ago re-render
  const [, setNowTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 60 * 1000);
    return () => clearInterval(t);
  }, []);

  /* ----- load profile + live counts (once) ----- */
  useEffect(() => {
    if (!uid) return;
    setLoadingHeader(true);

    let unsubFollowers = () => {};
    let unsubFollowing = () => {};

    (async () => {
      try {
        const snap = await getDoc(doc(db, 'users', uid));
        setProfile(snap.exists() ? snap.data() : null);
      } finally {
        setLoadingHeader(false);
      }
    })();

    // live followers/following counts
    unsubFollowers = onSnapshot(collection(db, 'users', uid, 'followers'), (s) => setFollowers(s.size));
    unsubFollowing = onSnapshot(collection(db, 'users', uid, 'following'), (s) => setFollowing(s.size));

    return () => {
      unsubFollowers();
      unsubFollowing();
    };
  }, [uid]);

  /* ----- load first page of posts ----- */
  const loadFirst = async () => {
    setInitialLoading(true);
    try {
      const qy = query(
        collection(db, 'dreams'),
        where('userId', '==', uid),
        orderBy('createdAt', 'desc'),
        qLimit(PAGE_SIZE)
      );
      const snap = await getDocs(qy);
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data(), __snap: d }));
      setPosts(rows);
      setLastDoc(snap.docs[snap.docs.length - 1] || null);
      setHasMore(snap.docs.length === PAGE_SIZE);
    } finally {
      setInitialLoading(false);
    }
  };
  useEffect(() => {
    setPosts([]); setLastDoc(null); setHasMore(true);
    if (uid) loadFirst();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  /* ----- load more (infinite scroll) ----- */
  const loadMore = async () => {
    if (!hasMore || loadingMore || !lastDoc) return;
    setLoadingMore(true);
    try {
      const qy = query(
        collection(db, 'dreams'),
        where('userId', '==', uid),
        orderBy('createdAt', 'desc'),
        startAfter(lastDoc),
        qLimit(PAGE_SIZE)
      );
      const snap = await getDocs(qy);
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data(), __snap: d }));
      setPosts((prev) => [...prev, ...rows]);
      setLastDoc(snap.docs[snap.docs.length - 1] || null);
      setHasMore(snap.docs.length === PAGE_SIZE);
    } finally {
      setLoadingMore(false);
    }
  };

  // intersection observer
  const sentinelRef = useRef(null);
  const ioRef = useRef(null);
  const gateRef = useRef(false);
  useEffect(() => {
    if (!sentinelRef.current) return;
    if (ioRef.current) { ioRef.current.disconnect(); ioRef.current = null; }
    ioRef.current = new IntersectionObserver(
      (entries) => {
        const e = entries[0];
        if (!e.isIntersecting) return;
        if (!hasMore || loadingMore || !lastDoc) return;
        if (gateRef.current) return;
        gateRef.current = true;
        Promise.resolve().then(async () => {
          await loadMore();
          gateRef.current = false;
        });
      },
      { root: null, rootMargin: '600px 0px 600px 0px', threshold: 0 }
    );
    ioRef.current.observe(sentinelRef.current);
    return () => { if (ioRef.current) ioRef.current.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, loadingMore, lastDoc, uid]);

  /* ----- like/unlike ----- */
  const toggleLike = async (post) => {
    const user = auth.currentUser;
    if (!user) return alert('Please log in to like posts.');
    const id = post.id;
    const myUid = user.uid;
    if (likePending[id]) return;

    setLikePending((p) => ({ ...p, [id]: true }));
    setPosts((prev) =>
      prev.map((d) => {
        if (d.id !== id) return d;
        const list = Array.isArray(d.likedByUid) ? d.likedByUid : [];
        const already = list.includes(myUid);
        return { ...d, likedByUid: already ? list.filter((x) => x !== myUid) : [...list, myUid] };
      })
    );

    try {
      await updateDoc(doc(db, 'dreams', id), {
        likedByUid: (Array.isArray(post.likedByUid) && post.likedByUid.includes(myUid))
          ? arrayRemove(myUid)
          : arrayUnion(myUid),
      });
    } catch (e) {
      // rollback
      setPosts((prev) =>
        prev.map((d) => {
          if (d.id !== id) return d;
          const list = Array.isArray(d.likedByUid) ? d.likedByUid : [];
          const curr = list.includes(myUid);
          return { ...d, likedByUid: curr ? list.filter((x) => x !== myUid) : [...list, myUid] };
        })
      );
      alert(e?.message || 'Failed to like/unlike');
    } finally {
      setLikePending((p) => { const { [id]: _, ...rest } = p; return rest; });
    }
  };

  /* ----- render ----- */
  if (loadingHeader) {
    return (
      <div className="container public-profile" style={{ maxWidth: 960, margin: '24px auto 40px' }}>
        <div className="card"><div className="loader" /></div>
      </div>
    );
  }
  if (!profile) {
    return (
      <div className="container public-profile" style={{ maxWidth: 960, margin: '24px auto 40px' }}>
        <div className="empty">
          <span className="emoji">🤷</span>
          <div>Profile Not Found.</div>
        </div>
      </div>
    );
  }

  const display = profile.displayName || profile.email || 'User';
  const avatar = profile.photoURL || defaultAvatar(display);
  const handle = profile.username ? `@${profile.username}` : uid ? `@${uid.slice(0, 6)}` : '';

  return (
    <div className="container public-profile" style={{ maxWidth: 960, margin: '24px auto 40px' }}>
      {/* Header */}
      <div className="card profile-header">
        <img
          className="profile-avatar"
          src={avatar}
          alt=""
          referrerPolicy="no-referrer"
          onError={(e) => (e.currentTarget.src = defaultAvatar(display))}
        />
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 800, fontSize: 18, lineHeight: 1.2 }}>{display}</div>
          <div className="muted" style={{ fontSize: 13 }}>{handle}</div>
          <div className="counts">
            <span className="chip">Followers: <strong>{followers}</strong></span>
            <span className="chip">Following: <strong>{following}</strong></span>
          </div>
          {profile.bio && (
            <div style={{ marginTop: 8, color: '#555', whiteSpace: 'pre-wrap' }}>
              {profile.bio}
            </div>
          )}
        </div>
        {me !== uid && <FollowButton targetUid={uid} />}
      </div>

      {/* Posts */}
      <h3 style={{ marginTop: 0, marginBottom: 10 }}>Posts</h3>

      {initialLoading && <div className="card"><p>Loading…</p></div>}

      {!initialLoading && posts.length === 0 && (
        <div className="empty">
          <span className="emoji">🗒️</span>
          <div>No Posts Yet.</div>
        </div>
      )}

      {/* Grid */}
      <div className="pp-grid">
        {posts.map((d) => {
          const liked = Array.isArray(d.likedByUid) && auth.currentUser?.uid
            ? d.likedByUid.includes(auth.currentUser.uid)
            : false;

          return (
            <PostCard
              key={d.id}
              post={d}
              display={display}
              handle={handle}
              isMe={me === uid}
              liked={liked}
              likeBusy={!!likePending[d.id]}
              onToggleLike={() => toggleLike(d)}
            />
          );
        })}
      </div>

      {/* infinite scroll sentinel */}
      <div ref={sentinelRef} style={{ height: 1 }} />
      <div className="load-hint">
        {loadingMore ? 'Loading More…' : hasMore ? 'Scroll To Load More' : posts.length ? 'End Of Posts.' : ''}
      </div>
    </div>
  );
}
