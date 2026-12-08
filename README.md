# Budżet domowy

Prywatna aplikacja do budżetu domowego (Adam i Ada). Dwie wersje z tego samego kodu:

- **online** (`docs/`, GitHub Pages: https://solwitsol.github.io/budzet/) – wspólne dane na telefonach i komputerze przez Firebase (logowanie Google), działa offline, instaluje się jak aplikacja (PWA). Konfiguracja: **[INSTRUKCJA.md](INSTRUKCJA.md)**;
- **lokalna** (`dist/budzet.html`) – jeden plik HTML, bez internetu i bez chmury (wersja awaryjna).

## Wersja lokalna – uruchomienie
1. Otwórz `dist/budzet.html` dwuklikiem (zalecany Chrome lub Edge).
2. Przy pierwszym uruchomieniu kliknij „Utwórz plik danych” i wskaż miejsce na `budzet-domowy.json`.
   Od tej chwili każda zmiana zapisuje się automatycznie w tym pliku (i dodatkowo w przeglądarce).
3. Po ponownym otwarciu Chrome może poprosić o zgodę na dostęp do pliku – kliknij „Połącz plik”.

Firefox/Safari nie pozwalają stronie zapisywać plików – wtedy dane są w przeglądarce, a kopię robi się przyciskiem „Pobierz kopię (JSON)”.

## Rozwój
- Kod źródłowy: `src/` (moduły ES). `node build.mjs` tworzy `dist/budzet.html` i `docs/` (wersja online).
  Build **nie nadpisuje** `docs/config.js` (jedyny plik z ustawieniami Firebase).
- Po zmianie kodu: `node build.mjs`, commit razem z `docs/` – GitHub Pages publikuje folder `docs/` z gałęzi `main`.
- Testy logiki: `npm test` (node:test, bez zależności).
- Testy w przeglądarce: `node tests/e2e.mjs` (wersja lokalna, szerokie ekrany), `node tests/e2e-mobile.mjs` (telefon 360 px: kafelki, klawiatura, limity, powtarzanie, motywy, przypomnienie) i `node tests/e2e-web.mjs` (wersja online: logowanie, synchronizacja dwóch urządzeń, offline, PWA; Firebase podmieniony na atrapę). Wymagają Playwright + Chrome; NBP jest mockowane.
- Lint: `eslint .`
- Brak sekretów. Konfiguracja Firebase w `docs/config.js` jest publiczna z założenia; dostęp chronią reguły Firestore (`docs/firestore.rules` lub generator w aplikacji).
- Połączenia sieciowe: `https://api.nbp.pl` (kursy), w wersji online także Firebase (`www.gstatic.com`, `*.googleapis.com`, `*.firebaseapp.com`).
