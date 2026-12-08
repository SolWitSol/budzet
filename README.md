# Budżet domowy

Prywatna aplikacja do budżetu domowego (Adam i Ada) w **jednym pliku HTML** – bez instalacji i serwera.

## Uruchomienie
1. Otwórz `dist/budzet.html` dwuklikiem (zalecany Chrome lub Edge).
2. Przy pierwszym uruchomieniu kliknij „Utwórz plik danych” i wskaż miejsce na `budzet-domowy.json`.
   Od tej chwili każda zmiana zapisuje się automatycznie w tym pliku (i dodatkowo w przeglądarce).
3. Po ponownym otwarciu Chrome może poprosić o zgodę na dostęp do pliku – kliknij „Połącz plik”.

Firefox/Safari nie pozwalają stronie zapisywać plików – wtedy dane są w przeglądarce, a kopię robi się przyciskiem „Pobierz kopię (JSON)”.

## Rozwój
- Kod źródłowy: `src/` (moduły ES), build łączy wszystko w `dist/budzet.html`: `node build.mjs`.
- Testy logiki: `npm test` (node:test, bez zależności).
- Testy w przeglądarce: `node tests/e2e.mjs` (Playwright + Chrome; NBP jest mockowane).
- Lint: `eslint .`
- Brak zmiennych środowiskowych i sekretów. Jedyne połączenie sieciowe: `https://api.nbp.pl` (kursy USD/EUR).
