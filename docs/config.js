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
    apiKey: "WKLEJ_TUTAJ",
    authDomain: "WKLEJ_TUTAJ",
    projectId: "WKLEJ_TUTAJ",
    storageBucket: "WKLEJ_TUTAJ",
    messagingSenderId: "WKLEJ_TUTAJ",
    appId: "WKLEJ_TUTAJ"
  },
  allowedEmails: [],
  householdId: "dom"
};
