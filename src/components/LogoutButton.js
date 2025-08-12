import React from 'react';
import { useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase';

const LogoutButton = () => {
  const navigate = useNavigate();

  const handleLogout = () => {
    signOut(auth)
      .then(() => {
        alert("Logged out successfully");
        navigate('/login');
      })
      .catch((error) => {
        console.error("Logout error:", error);
        alert("Failed to logout");
      });
  };

  return (
    <button
      onClick={handleLogout}
      style={{
        backgroundColor: 'crimson',
        color: 'white',
        padding: '8px 16px',
        border: 'none',
        borderRadius: '6px',
        cursor: 'pointer',
        marginTop: '10px'
      }}
    >
      🔓 Logout
    </button>
  );
};

export default LogoutButton;
