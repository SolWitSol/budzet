// =====================================================================
//  KONFIGURACJA – jedyny plik, który trzeba uzupełnić (patrz INSTRUKCJA.md)
// =====================================================================
//  1. W konsoli Firebase: Ustawienia projektu → Twoje aplikacje → Konfiguracja.
//     Skopiuj wartości z "const firebaseConfig = { ... }" i wklej poniżej
//     w miejsce WKLEJ_TUTAJ (zostaw cudzysłowy).
//  2. Te dane NIE są tajne – Google je tak projektuje. Dostęp do danych chronią
//     reguły Firestore (tylko Wasze dwa adresy Gmail).
//  3. allowedEmails możesz zostawić puste: repozytorium jest publiczne, więc
//     wpisane tu adresy byłyby widoczne dla każdego. Reguły i tak wpuszczą
//     tylko Was.
// =====================================================================
window.BUDZET_CONFIG = {
  firebase: {
   apiKey: "AIzaSyAB-_CWOUKz1I6wgtG90D977rjGdpj2Vnk",
  authDomain: "budzet-dd52f.firebaseapp.com",
  projectId: "budzet-dd52f",
  storageBucket: "budzet-dd52f.firebasestorage.app",
  messagingSenderId: "257353295955",
  appId: "1:257353295955:web:b1f5cae6cfc4624f783ea6"
  },
  allowedEmails: [],
  householdId: "dom"
};
