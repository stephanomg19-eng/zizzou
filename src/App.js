import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './firebase';
import { ensureUserDoc } from './lib/ensureUserDoc';

import Home from './components/Home';
import Login from './components/Login';
import Signup from './components/Signup';
import PostDream from './components/PostDream';
import DreamFeed from './components/DreamFeed';
import MyDreams from './components/MyDreams';
import Navbar from './components/Navbar';
import Profile from './components/Profile';
import UserProfile from './components/UserProfile';

// Pages
import PublicProfile from './pages/PublicProfile';
import FollowingFeed from './pages/FollowingFeed';

// One-time maintenance tool (remove after use)
import BackfillAuthorStamp from './pages/BackfillAuthorStamp';

function App() {
  const [user, setUser] = React.useState(null);
  const [loading, setLoading] = React.useState(true);

  // NEW: search text coming from the Navbar
  const [navQuery, setNavQuery] = React.useState('');

  React.useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);

      if (currentUser) {
        try {
          // Make sure /users/{uid} has displayName/email/photoURL
          await ensureUserDoc(currentUser);
        } catch (e) {
          console.error('Error ensuring user doc:', e);
        }
      }

      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  if (loading) return <p>Loading...</p>;

  return (
    <Router>
      {/* Pass search handler to Navbar when logged in */}
      {user && <Navbar onSearch={setNavQuery} />}

      <Routes>
        {user ? (
          <>
            {/* Primary app routes */}
            <Route path="/" element={<DreamFeed externalQuery={navQuery} />} />
            <Route path="/post" element={<PostDream />} />
            <Route path="/mydreams" element={<MyDreams />} />
            <Route path="/profile" element={<Profile />} />

            {/* Legacy profile by email (old links) */}
            <Route path="/user/:email" element={<UserProfile />} />

            {/* Public profile by UID */}
            <Route path="/u/:uid" element={<PublicProfile />} />

            {/* Following-only feed */}
            <Route path="/following" element={<FollowingFeed />} />

            {/* One-time maintenance tool (run and then remove) */}
            <Route path="/tools/backfill" element={<BackfillAuthorStamp />} />

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" />} />
          </>
        ) : (
          <>
            {/* Public / auth routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            {/* Optional landing page if you use it */}
            <Route path="/home" element={<Home />} />

            {/* Fallback to login */}
            <Route path="*" element={<Navigate to="/login" />} />
          </>
        )}
      </Routes>
    </Router>
  );
}

export default App;
