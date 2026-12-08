// Reads window.BUDZET_CONFIG (file config.js in the web version) and checks that it was filled in.
// The Firebase web config is public by design; access is guarded by Firestore rules (buildRules).

export const FIREBASE_SDK_VERSION = '13.4.0';
const FIREBASE_KEYS = ['apiKey', 'authDomain', 'projectId', 'appId'];
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const HOUSEHOLD_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PLACEHOLDER_RE = /wklej|example\.com|TU_|xxx/i;

/** @returns {{ present: boolean, ok: boolean, problems: string[], config: object|null }} */
export function readCloudConfig(raw) {
  if (raw === undefined || raw === null) return { present: false, ok: false, problems: [], config: null };
  const problems = [];
  if (typeof raw !== 'object') return { present: true, ok: false, problems: ['Plik config.js ma nieprawidłowy format.'], config: null };

  const fb = raw.firebase && typeof raw.firebase === 'object' ? raw.firebase : {};
  for (const key of FIREBASE_KEYS) {
    const v = fb[key];
    if (typeof v !== 'string' || !v.trim() || PLACEHOLDER_RE.test(v)) problems.push(`Uzupełnij firebase.${key} (skopiuj z konsoli Firebase).`);
  }

  const emails = Array.isArray(raw.allowedEmails) ? raw.allowedEmails.map((e) => String(e).trim().toLowerCase()) : [];
  const valid = emails.filter((e) => EMAIL_RE.test(e) && !PLACEHOLDER_RE.test(e));
  // The list is optional: the real guard is the Firestore rules. In a public repository this file is public,
  // so the guide recommends leaving it empty.
  if (valid.length !== emails.length) problems.push('Któryś adres w allowedEmails jest nieprawidłowy albo jest jeszcze przykładowy.');

  const householdId = raw.householdId === undefined ? 'dom' : raw.householdId;
  if (typeof householdId !== 'string' || !HOUSEHOLD_RE.test(householdId)) problems.push('householdId może zawierać tylko litery, cyfry, - i _.');

  const config = { firebase: { ...fb }, allowedEmails: [...new Set(valid)], householdId: typeof householdId === 'string' ? householdId : 'dom' };
  return { present: true, ok: problems.length === 0, problems, config };
}

export function isEmailAllowed(config, email) {
  if (!email) return false;
  return config.allowedEmails.length === 0 || config.allowedEmails.includes(String(email).trim().toLowerCase());
}

export const isValidEmail = (e) => EMAIL_RE.test(String(e).trim().toLowerCase());

/** Firestore security rules for the given e-mails. Only addresses that passed validation are ever embedded. */
export function buildRules(emails) {
  const list = emails.map((e) => String(e).trim().toLowerCase()).filter((e) => EMAIL_RE.test(e)).map((e) => `'${e}'`).join(', ');
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Dostęp tylko dla zalogowanych kontem Google z tej listy (małymi literami):
    function allowed() {
      return request.auth != null
        && request.auth.token.email_verified == true
        && request.auth.token.email.lower() in [${list}];
    }

    function validDoc() {
      return request.resource.data.keys().hasOnly(['data', 'rev', 'savedAt', 'savedBy'])
        && request.resource.data.data is string
        && request.resource.data.data.size() < 900000
        && request.resource.data.rev is int;
    }

    match /households/{householdId} {
      allow read: if allowed();
      allow create: if allowed() && validDoc() && request.resource.data.rev == 1;
      allow update: if allowed() && validDoc() && request.resource.data.rev == resource.data.rev + 1;
      allow delete: if false;
    }

    match /{document=**} {
      allow read, write: if false;
    }
  }
}
`;
}
