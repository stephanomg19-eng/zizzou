import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { auth } from "../firebase";
import { onAuthStateChanged } from "firebase/auth";

const Navbar = ({ onSearch }) => {
  const navigate = useNavigate();
  const location = useLocation();

  const [openSearch, setOpenSearch] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [user, setUser] = useState(() => auth.currentUser);
  const inputRef = useRef(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setUser(u));
    return () => unsub();
  }, []);

  useEffect(() => {
    if (openSearch && inputRef.current) inputRef.current.focus();
  }, [openSearch]);

  useEffect(() => {
    setMobileOpen(false); // close mobile sheet on route change
  }, [location.pathname]);

  const handleLogout = async () => {
    try {
      await auth.signOut();
      navigate("/login");
    } catch (err) {
      alert("Error logging out");
    }
  };

  const submitSearch = () => {
    const q = (inputRef.current?.value || "").trim();
    if (!q) return;
    onSearch ? onSearch(q) : console.log("Search:", q);
  };

  const isActive = (path) =>
    location.pathname === path ? "nav-link is-active" : "nav-link";

  return (
    <>
      <header className="navbar">
        <div className="nav-inner">
          {/* Left: brand */}
          <Link to="/" className="nav-logo brand-gradient">Zizzou</Link>

          {/* Center: primary links (only Home) */}
          <nav className="nav-links" aria-label="Primary">
            <Link to="/" className={isActive("/")}>
              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="currentColor" d="M12 3l9 7h-3v9h-5v-6h-2v6H6v-9H3l9-7z"/>
              </svg>
              <span>Home</span>
            </Link>
          </nav>

          {/* Right: Search • Profile (icon) • Logout (icon) • Burger */}
          <div className="nav-actions">
            <button
              className="icon-btn"
              aria-label="Search"
              title="Search"
              onClick={() => setOpenSearch((v) => !v)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
                <path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>

            {/* Profile icon button */}
            <button
              className="icon-btn profile-btn"
              aria-label="Profile"
              title="Profile"
              onClick={() => navigate("/profile")}
            >
              {user?.photoURL ? (
                <img src={user.photoURL} alt="" className="nav-avatar" referrerPolicy="no-referrer" />
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="currentColor" d="M12 12a5 5 0 100-10 5 5 0 000 10zm0 2c-4.4 0-8 2.2-8 5v1h16v-1c0-2.8-3.6-5-8-5z"/>
                </svg>
              )}
            </button>

            {/* Logout icon */}
            {user && (
              <button
                className="icon-btn danger"
                aria-label="Log out"
                title="Log out"
                onClick={handleLogout}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="currentColor" d="M12 2a1 1 0 011 1v8a1 1 0 11-2 0V3a1 1 0 011-1zm6.36 2.64a1 1 0 011.41 1.41A9 9 0 1112 3a1 1 0 010 2 7 7 0 107.36-.36z"/>
                </svg>
              </button>
            )}

            {/* Mobile burger */}
            <button
              className="nav-menu-btn"
              aria-label="Menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((v) => !v)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="currentColor" d="M3 6h18v2H3V6zm0 5h18v2H3v-2zm0 5h18v2H3v-2z"/>
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile sheet */}
        <div className={`nav-mobile ${mobileOpen ? "is-open" : ""}`}>
          <div className="nav-list">
            <Link to="/" className={isActive("/")}>Home</Link>
            <Link to="/profile" className={isActive("/profile")}>Profile</Link>
            {user && (
              <button className="nav-ghost" onClick={handleLogout}>
                <span style={{display:'inline-flex',alignItems:'center',gap:8}}>
                  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="currentColor" d="M12 2a1 1 0 011 1v8a1 1 0 11-2 0V3a1 1 0 011-1zm6.36 2.64a1 1 0 011.41 1.41A9 9 0 1112 3a1 1 0 010 2 7 7 0 107.36-.36z"/>
                  </svg>
                  Logout
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Slide-down search */}
      <div className={`nav-search ${openSearch ? "is-open" : ""}`}>
        <div className="container nav-search-row">
          <input
            ref={inputRef}
            type="text"
            placeholder="Search dreams…"
            onKeyDown={(e) => e.key === "Enter" && submitSearch()}
          />
          <button className="button" onClick={submitSearch}>Go</button>
        </div>
      </div>
    </>
  );
};

export default Navbar;
