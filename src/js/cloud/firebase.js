import { FIREBASE_SDK_VERSION } from './config.js';

// Thin wrapper over the Firebase SDK (loaded from Google's CDN only in the online version).
// Everything Firebase-specific lives here; sync.js only sees subscribe/commit.

const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/`;

export async function loadFirebase(config) {
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${CDN}firebase-app.js`),
    import(`${CDN}firebase-auth.js`),
    import(`${CDN}firebase-firestore.js`),
  ]);
  const app = appMod.initializeApp(config.firebase);
  // getAuth keeps the session in IndexedDB (falling back to localStorage), so signing in once is enough.
  // Ask the browser not to clear that storage when it is short on space.
  navigator.storage?.persist?.().catch(() => {});
  const auth = authMod.getAuth(app);
  const db = fsMod.initializeFirestore(app, { localCache: fsMod.memoryLocalCache() });
  const ref = fsMod.doc(db, 'households', config.householdId);
  authMod.getRedirectResult(auth).catch(() => {});

  return {
    onUser(fn) {
      return authMod.onAuthStateChanged(auth, (u) => fn(u ? { email: u.email, name: u.displayName || u.email, verified: u.emailVerified } : null));
    },
    async signIn() {
      const provider = new authMod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        await authMod.signInWithPopup(auth, provider);
      } catch (err) {
        if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(err?.code)) {
          await authMod.signInWithRedirect(auth, provider);
          return;
        }
        throw err;
      }
    },
    signOut: () => authMod.signOut(auth),
    adapter: {
      subscribe(onDoc, onError) {
        return fsMod.onSnapshot(ref, (snap) => onDoc(snap.exists() ? snap.data() : null), onError);
      },
      commit(build) {
        return fsMod.runTransaction(db, async (t) => {
          const snap = await t.get(ref);
          const remote = snap.exists() ? snap.data() : null;
          const next = build(remote);
          if (!next) return remote;
          t.set(ref, next);
          return next;
        });
      },
    },
  };
}
