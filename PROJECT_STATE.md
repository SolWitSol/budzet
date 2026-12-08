# Stan projektu

**Stack:** czysty HTML/CSS/JS (bez bibliotek), build do jednego pliku `dist/budzet.html`.

## Model danych (`src/js/core/model.js`, wersja 1)
- `accounts` – konta wirtualne: `location` = `oko` (część OKO Adam), `ing` (część Adam ING), `own` (osobne konto). Saldo = `opening` + wpłaty − wydatki ± przeniesienia.
- `categories` – wydatki stałe poza kontami (flaga `loan` = kredyt → „Kredyty ogółem”).
- `transactions` – `income` (Adam/Ada), `deposit`, `spend`, `expense`, `transfer`. Kwoty w groszach (int).
- `snapshots` – salda miesięczne: ING, OKO, ŻR, USD, EUR (+ kurs z chwili zapisu). Puste pole = wartość przeniesiona z wcześniejszego miesiąca.
- `fx` – kurs USD/EUR: tryb auto (NBP) / ręczny; offline używa ostatniego kursu NBP lub ręcznego.

## Kluczowe wzory (`src/js/core/calc.js`)
- Oszczędności = OKO − konta wirtualne na OKO.
- Razem do dyspozycji = ING + OKO + konta osobne + ŻR + $·kurs + €·kurs (= ING + oszczędności + wszystkie konta wirtualne + gotówka; konta „na ING” są w saldzie ING).
- Wydatki z budżetu = wpłaty na konta wirtualne + wydatki stałe. Do rozdysponowania (= Zostało) = przychody wspólne − wydatki stałe − wpłaty na konta.
- Faktycznie wydane = wydatki stałe + zakupy z kont wirtualnych (np. ile poszło na auto). Nigdy nie dodajemy do siebie wpłat i zakupów z kont (podwójne liczenie).

## Decyzje
- Zakładka „Arkusz” (`views/sheet.js`, `core/grid.js`): miesiące × kolumny (przychody, kategorie, konta). Komórka = suma wpisów; edytowalna, gdy ma 0–1 wpis, a kilka wpisów zmienia się w „Wpisach”.
- Formularz wpisu bez list rozwijanych (przyciski kont/kategorii); przy wpłacie pokazuje kwotę do rozdysponowania i ostrzega po przekroczeniu.
- Konta/kategorie z historią nie mogą być usunięte – tylko archiwizowane (historia sald się nie zmienia).
- Podsumowanie roku: reguły w `core/summary.js`, bez AI.

## Znane ograniczenia
- Zapis do pliku tylko w Chrome/Edge (File System Access API).
- Przeniesienie między kontem na OKO a kontem osobnym zmienia sumę „Razem” do czasu wpisania nowego salda OKO (realny przelew bankowy trzeba odzwierciedlić w saldach).

## Ostatnie prace
- 2026-12-08: pierwsza wersja, 40 testów logiki + 30 kroków testu w przeglądarce.
- 2026-12-08: ustawianie salda kont (typ wpisu `setbalance`, działa od początku dnia, nie wpływa na statystyki), „Zacznij od zera”.
- 2026-12-08: czytelność – większy tekst, stałe kolory znaczeń (--k-* w tokens.css), szeroki Arkusz.
- 2026-12-08: Szybki wpis na pulpicie = wszystkie pola naraz (`views/bulkForm.js`, `core/bulk.js`).
- 2026-12-08: Arkusz, do rozdysponowania, faktyczne wydatki na rzeczy; usunięto przełącznik wliczania zakupów z kont.
- 2026-12-08: import danych 2026 z arkusza (osobny plik JSON), nowy ciemny motyw (granat + neon), próg 0 = bez ostrzeżenia.
