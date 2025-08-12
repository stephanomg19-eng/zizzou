// src/firebase.js
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: 'AIzaSyBBv-U-8XP7JnWxPB8Wvv1XTC_3-TPYZoA',
  authDomain: 'zizzou-56955.firebaseapp.com',
  projectId: 'zizzou-56955',
  // IMPORTANT: this is the bucket NAME, not a URL
  storageBucket: 'zizzou-56955.appspot.com',
  messagingSenderId: '339692754527',
  appId: '1:339692754527:web:3aafc840472c287f8dadea',
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app); // <- now exported
export default app;
