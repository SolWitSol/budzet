# Stan projektu

**Stack:** czysty HTML/CSS/JS (bez bibliotek), build do jednego pliku `dist/budzet.html` oraz wersji online `docs/` (GitHub Pages + Firebase SDK 13.4.0 z CDN gstatic, ładowany dynamicznie).

## Model danych (`src/js/core/model.js`, wersja 1)
- `accounts` – `location` = `oko` (wirtualne, część OKO Adam), `ing` (wirtualne, część Adam ING), `own` (osobne konto FIZYCZNE: Żarcie, Subskrypcje, Wolne środki Adam/Ada – dodaje się do sumy). Flaga `deleted` = usunięte z historią (ukryte w listach i sumach, wpisy zostają jako „Nazwa (usunięte)”, można przywrócić; konto bez historii jest usuwane całkiem). Migracja `settings.migrations.ownAccounts` przenosi cztery domyślne konta na `own` jednorazowo.
- Wpłata z przychodów może iść też na `@savings` (Oszczędności OKO Adam), `@ing`, `@zr` – tylko zmniejsza „do rozdysponowania”, salda nadal z „Salda i waluty” (bez podwójnego liczenia). Saldo = `opening` + wpłaty − wydatki ± przeniesienia.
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

## Interfejs telefonu (2026-12-08)
- Dolne menu: Dodaj (`views/start.js`), Konta (`views/dashboard.js` → `renderAccountsOverview`), Statystyki, Arkusz, Więcej (`views/more.js`). Pozostałe ekrany (Wpisy, Podsumowanie roku, Salda i waluty, Wiele wpisów, Konta i kategorie, Ustawienia, Chmura i kopie) otwierają się z „Więcej” (`PAGES` w `app.js`).
- Dodawanie wpisu: kafelek → arkusz z klawiaturą (`views/entrySheet.js`, `core/keypad.js`) → `update()`. Dialogi: `views/itemDialogs.js` (nowe konto, kategoria, przelew, edycja).
- Nowe pola danych (schemat nadal v1, stare kopie się wczytują): `categories[].color/limit`, `transactions[].by/at`, `recurring[]` (stałe wpisy; id wpisu `<id>@<RRRR-MM>`, więc dwa telefony nie dublują wpisów).
- `core/recurring.js` (powtarzanie), `core/reminder.js` (przypomnienie od 10. dnia + plik .ics), `core/calc.js` (`accountFill`, `limitStatus`, `recentEntries`).
- Ustawienia tylko dla urządzenia (`prefs.js`, localStorage `budzet-domowy:prefs`): kto korzysta (`me`), motyw (`theme`), odrzucone przypomnienie.
- Motyw jasny/ciemny: tokeny w `tokens.css` (`:root[data-theme="light"]`), style telefonu w `css/mobile.css`.
- Powiadomienia push przy zamkniętej aplikacji wymagają serwera (Cloud Functions, plan płatny) – nie robimy; zamiast tego pasek w aplikacji i wydarzenie kalendarza.

## Wersja online (`src/js/cloud/`, `src/web/`)
- `cloud/config.js` – odczyt i walidacja `window.BUDZET_CONFIG` (plik `docs/config.js`), generator reguł Firestore.
- `cloud/sync.js` – silnik synchronizacji niezależny od Firebase (adapter `subscribe`/`commit`): lokalna kopia jest zawsze pierwsza, do chmury idzie po 1,5 s; transakcja z licznikiem `rev`; meta (`base`, `rev`, `dirty`) w localStorage `budzet-domowy:sync`.
- `core/merge.js` – scalanie trójstronne (base/lokalna/zdalna) po id; ten sam element zmieniony na obu urządzeniach → wygrywa wersja wysyłana; usunięcie wygrywa, chyba że druga strona edytowała.
- `cloud/firebase.js` – jedyne miejsce z API Firebase (logowanie popup → redirect, dokument `households/{householdId}`, pamięć podręczna Firestore w RAM, bo offline obsługuje nasza kopia lokalna).
- Dane w chmurze: jeden dokument `{data: JSON, rev, savedAt, savedBy}`; reguły dopuszczają tylko wskazane e-maile, `rev` musi rosnąć o 1, brak usuwania.
- Nowe urządzenie z pustymi danymi przejmuje dane z chmury; urządzenie z danymi przy pierwszym połączeniu scala obie kopie (nic nie ginie).
- `src/web/sw.js` – PWA offline: własne pliki network-first, SDK Firebase cache-first.

## Znane ograniczenia
- Wersja online: dokument Firestore ma limit 1 MiB (wystarcza na wiele lat wpisów; reguły tną przy 900 kB).
- Logowania prawdziwym kontem Google nie dało się sprawdzić w środowisku testowym – testy używają atrapy Firebase.
- Zapis do pliku tylko w Chrome/Edge (File System Access API).
- Przeniesienie między kontem na OKO a kontem osobnym zmienia sumę „Razem” do czasu wpisania nowego salda OKO (realny przelew bankowy trzeba odzwierciedlić w saldach).

## Ostatnie prace
- 2026-12-08: wersja online (GitHub Pages + Firebase, PWA, synchronizacja z scalaniem), INSTRUKCJA.md; 73 testy logiki, 35 + 14 kroków w przeglądarce.
- 2026-12-08: pierwsza wersja, 40 testów logiki + 30 kroków testu w przeglądarce.
- 2026-12-08: ustawianie salda kont (typ wpisu `setbalance`, działa od początku dnia, nie wpływa na statystyki), „Zacznij od zera”.
- 2026-12-08: czytelność – większy tekst, stałe kolory znaczeń (--k-* w tokens.css), szeroki Arkusz.
- 2026-12-08: Szybki wpis na pulpicie = wszystkie pola naraz (`views/bulkForm.js`, `core/bulk.js`).
- 2026-12-08: Arkusz, do rozdysponowania, faktyczne wydatki na rzeczy; usunięto przełącznik wliczania zakupów z kont.
- 2026-12-08: import danych 2026 z arkusza (osobny plik JSON), nowy ciemny motyw (granat + neon), próg 0 = bez ostrzeżenia.

## Podkategorie, kolejność, zapłacone (grudzień 2026)
- Konta i kategorie mają `subs: [{id,name}]` i opcjonalną `defaultSub` (tylko podpowiedź w klawiaturze). Wpis `spend`/`expense` ma opcjonalne `subId`. Usunięcie podkategorii zostawia wpisy bez podkategorii.
- Domyślnie: Auto (Paliwo★, Naprawy, Części, Ubezpieczenie), konto JDG (ZUS, Księgowość), kategorie Kredyty (4 raty) i Media (Czynsz, Prąd, Play), Nadpłata, „Poza budżetem” (`special: 'outside'`, osobny kafelek, opis obowiązkowy tylko przy wpisie z aplikacji – `entryProblem`). „Żarcie” → „Jedzenie”.
- Migracja `settings.migrations.subcategories` (jednorazowa, te same id na każdym telefonie): stare osobne wydatki stałe trafiają do podkategorii; stary ZUS/księgowość staje się wpłatą + wydatkiem na JDG (ta sama kwota i dzień – „do rozdysponowania” bez zmian).
- Kolejność: pole `order` na kontach i kategoriach (strzałki ↑↓ w „Konta i kategorie”), sortowanie po scaleniu urządzeń. Podkategorie: kolejność w tablicy.
- `state.paid`: `{ 'RRRR-MM|kategoria|podkategoria': true }` – oznaczenia „zapłacone” per miesiąc (strona „Stałe wydatki”, kropka na kafelkach, licznik na starcie). Status zapłacone ustawia wyłącznie użytkownik, po potwierdzeniu; wpisy (także powtarzane) go nie zmieniają. Kategoria ma flagę `track` (Nadpłata i Poza budżetem: nie).
- Statystyki: przełącznik Ogólnie / Szczegółowo (`bySub`). Kolor: palety + dowolny (`<input type=color>`).
- Zapłacone (ostateczne zasady): przy dodawaniu wydatku w śledzonej podkategorii pytanie „Zapłacone? Nie/Tak” (domyślnie Nie); wpisy powtarzane zawsze niezapłacone; na górze ekranu Dodaj zwarta rubryka „Do zapłaty: N · suma” (zwinięta, rozwijana stuknięciem, „Zapłacone” jednym stuknięciem, tylko pozycje z kwotą w bieżącym miesiącu); strona „Stałe wydatki” przełącza jednym stuknięciem. Dodawanie kont i kategorii tylko w „Konta i kategorie” (nie na ekranie głównym ani w „Konta”).
- Aktualizacje wersji online: `sw.js` pobiera pliki z `cache: 'no-store'`, rejestracja z `updateViaCache: 'none'`; przy każdym otwarciu aplikacja sprawdza wersję w `sw.js` (hash w `data-version`) – raz sama odświeża, potem pokazuje pasek „Jest nowa wersja – Odśwież”; Ustawienia → „Odśwież aplikację teraz” (wyrejestrowanie SW + czyszczenie cache + przeładowanie).
- Pytanie „Zapłacone? Tak / Nie” to okno po stuknięciu Zapisz (bez domyślnej odpowiedzi; Esc/Anuluj wraca do klawiatury bez zapisu); dla śledzonej kategorii z wybraną podkategorią (lub bez podkategorii). Schemat danych = 2 (starsze wersje aplikacji odmawiają wczytania zamiast kasować podkategorie); jednorazowa naprawa `subsRepair` przywraca domyślne podkategorie, jeśli stary klient je skasował. Statystyki mają sekcję „Oszczędności” (odłożone z przychodów na OKO/ING/ŻR, stan i przyrost; bez podwójnego liczenia z wydatkami).
- Konta rotacyjne (schemat 3): konta fizyczne `Rotacyjne Adam` / `Rotacyjne Ada` (flaga `rotating`, ustawiana też w formularzu konta). Wpłata na nie – zwykła (z przychodów). Stuknięcie w ekranie Dodaj → Wydatek otwiera okno „Uzupełnij”: wiele pozycji (konto wirtualne · podkategoria · kwota) → zwykłe wpisy `spend` na kontach wirtualnych z `via` (konto rotacyjne) i `grp` (id uzupełnienia, do cofnięcia jednym stuknięciem). Saldo konta rotacyjnego się nie zmienia (zakupy kartą nie są wpisywane), więc nic nie liczy się podwójnie i nie powstaje sztuczny przychód (`core/refill.js`).
- „Wiele wpisów naraz”: podkategorie mają własne pola (pod nazwą konta/kategorii + pole „bez podkategorii”). Ostatnie wpisy na ekranie Dodaj: 5.

## Rotacyjne Adam / Ada (schemat 4)
- To NIE są konta. Przy wydatku z konta wirtualnego i przy „Poza budżetem" jest opcjonalny wybór „💳 Rotacyjne: Adam / Ada" (pole `card` we wpisie `spend`/`expense`). Salda i statystyki liczą się normalnie, znacznik niczego nie dodaje (`byCard` w `monthStats` to tylko notatka).
- Statystyki: sekcja „Konta rotacyjne – ile przelać" (wybór miesiąca): suma na kartę i podział na konto › podkategorię (`views/cardStats.js`).
- Migracja danych v3: uzupełnienia (`via`/`grp`) → `card`; nieużywane konta Rotacyjne znikają, użyte (z wpisami) zostają jako zwykłe konta, nic nie ginie. `SCHEMA_VERSION = 4`, starsze wersje aplikacji odmawiają wczytania.
- Usunięte: okno „Uzupełnij", linki awaryjne, flaga `rotating`.

## „Razem do dyspozycji” i „Na rotacyjnych”
- Ekran główny pokazuje tylko „Razem do dyspozycji” i „Na rotacyjnych”. „Do rozdysponowania” jest przy wpłatach na konto i w „Wiele wpisów na raz” (oraz na Pulpicie).
- Założenie: `settings.rotatingPool` (domyślnie 2000 zł na kartę, zmiana w Ustawieniach) to kwota, do której konto rotacyjne jest co miesiąc dobijane. „Na rotacyjnych” = pula − wydatki oznaczone kartą w danym miesiącu (do wybranego dnia). `position().total` zawiera tę kwotę (bo pieniądze na rotacyjnych leżą fizycznie poza ING/OKO).

## Rotacyjne jako konta fizyczne przyjmujące wpłaty
- `ROTATING_TARGETS` (`@rot_adam`, `@rot_ada`): cele wpłat (tylko wpłaty z przychodów; widoczne w „Wpłata na konto”, w „Wiele wpisów na raz” i filtrach, nie na ekranie wydatków).
- Saldo: `rotatingBalance` = pula + wpłaty − zapłacone kartą w danym miesiącu. Wpłata podnosi saldo, „Na rotacyjnych” i „Razem do dyspozycji”, a zmniejsza „do rozdysponowania”.
- Kwotę ustawisz w „Ustaw salda kont" (sekcja Konta rotacyjne) albo w Ustawieniach (pula); `setRotatingBalance` przelicza pulę tak, by saldo na wybrany dzień było dokładnie takie, jak wpisano.

## Zakładka „Konta”: wszystkie konta i historia
- Lista: konta wirtualne, fizyczne, „Konta rotacyjne” (Adam, Ada) i „Oszczędności” (OKO, ING, ŻR). Każda karta otwiera widok konta (`views/accountDetail.js`, `ui.accountId`) ze wszystkimi wpisami: wpłaty, wydatki, przelewy (z/na), ustawienia salda; przy rotacyjnych także płatności kartą 💳.

## Raporty od 10. do 9. i „do wyjaśnienia”
- `core/report.js`: okres raportu = od 10. dnia miesiąca do 9. następnego (`periodKey`, `periodRange`). `periodReport`: ile przelać na każdą kartę (podział konto › podkategoria) oraz lista wydatków z kont wirtualnych i „Poza budżetem” bez oznaczonej karty („Wydano, ale nie wiadomo skąd”). `assignCard` przypisuje Adam / Ada albo `none` („Nie z karty”).
- Statystyki: sekcja „Raport rotacyjnych (od 10. do 9.)” z wyborem okresu i szybkimi przyciskami przy każdym wpisie do wyjaśnienia. Ekran główny: od 10. baner z raportem za zakończony okres (przycisk Zobacz / Później).
- `rotatingBalance` liczy płatności kartą w bieżącym okresie 10.–9. (przelew uzupełniający zakładany 10.). Pozostałe statystyki (miesięczne, roczne) bez zmian; znaczniki niczego nie dodają do wydatków.

## Audyt poprawności (grudzień 2026)
- `tests/audit.test.mjs` (30+ testów): wzory, które muszą zachodzić dla DOWOLNYCH wpisów (losowe budżety), granice kwot i dat, scalanie telefonów, powtarzane wpisy, usuwanie kont, raporty 10.–9., migracja v3. `tests/e2e-audit.mjs`: losowe budżety wczytane do prawdziwej aplikacji, liczby na ekranach porównane z obliczeniami.
- Poprawki: saldo rotacyjnych liczone zdarzeniami (ustawienie salda nie zmienia historii), brak „-0” i „−0 zł”, „Poza budżetem” i kategorie ze stałymi wpisami nie do usunięcia.
- Ikona marki: moneta „zł” (nagłówek, favicon, ikony PWA).

## Arkusz i „Do zapłaty”
- Arkusz był rozjechany, bo tabela miała klasę `.sheet`, która w `mobile.css` oznacza okno wpisu z klawiaturą (`display:flex`). Tabela ma teraz klasy `year-sheet*`. W arkuszu są też kolumny wpłat na rotacyjne (żeby „Do rozdysponowania” się zgadzało), a komórki sum mają `data-cents`. Test `tests/e2e-audit.mjs` sprawdza, że arkusz jest tabelą i że sumy równają się sumom roku.
- „Do zapłaty”: po rozwinięciu kwotę każdej pozycji można zmienić (`setDueAmount`): działa dla pozycji z jednym wpisem w miesiącu, status „zapłacone” się nie zmienia; powtarzany wpis ma dalej starą kwotę na kolejne miesiące.

## Arkusz roczny i ikony kont
- Zakładka „Arkusz” jest tylko do odczytu (bez pól `input`); liczby są sumami z wpisów (`core/grid.js`: `cellValue`), „—” = brak wpisów.
- Ikony kont: pole opcjonalne `icon` na koncie (schemat v5). `ui/iconset.js` – ikony wbudowane (currentColor, kolor ustawia konto), `ui/icons-custom.js` – generowane z `src/icons/*.svg` przez `tools/import-icons.mjs` (nazwa pliku = nazwa konta ⇒ ikona automatyczna). Wybór ikony: edycja konta (`iconPicker` w `views/common.js`). Instrukcja dla użytkownika: ICONY.md.
- Naprawiono osierocony `@media (pointer: coarse) {` w components.css, który zawężał późniejsze style do urządzeń dotykowych.
- Własne ikony użytkownika (16 SVG) leżą w `src/icons/`, import: `node tools/import-icons.mjs`. Konta złożone mają dwie ikony obok siebie (`OWN_BY_ID` w `ui/iconset.js`: rotacyjne+Adam/Ada, wolne środki+Adam/Ada); Adam ING tylko własna ikona. Kafelki startowe są kwadratowe (ikona na środku, nazwa pod spodem).
- Pola `input[type=text]` mają globalnie `width:100%` (components.css) – własne wąskie pola (np. `.due .due__input`) muszą mieć selektor co najmniej tak samo szczegółowy.
- „Nie z karty” → „Poza budżetem” (nazwa w UI; w danych nadal `card: 'none'`, więc istniejące wpisy i sumy bez zmian, brak migracji). Wybór wymaga opisu: `entryProblem`, pole opisu w arkuszu wpisu i formularzu, a w „do wyjaśnienia” (`cardStats`) wiersz sam prosi o opis (`assignCard(state, id, card, note)`). Księgowo nic się nie zmienia: to nadal wydatek z konta wirtualnego, tylko nie z karty rotacyjnej.
- Kafelki przychodu: ikona „przychód” + Adam/Ada (`person_Adam`/`person_Ada` w `OWN_BY_ID`).
- Ikonę ma też kategoria (pole `icon`, schemat v5); wybór w edycji jest zwijany („Zmień ikonę”, `iconPicker` = `<details>`).
- Komputer (≥900 px): nagłówek i pasek sekcji są przyklejone (`--topbar-h` ustawiane w `syncTopbarHeight`), logo „zł Budżet domowy” to link na `#add`. Poniżej 900 px pasek jest dolny.
- Kontrola ucięć na telefonach: skrypt sprawdzał 320/360/390/412 px, oba motywy, wszystkie ekrany i okna (ucięcia, wyjście poza ekran, nakładanie kontrolek). Znane fałszywe alarmy: ukryty tytuł okna wpisu (sr-only) i przyklejony pasek „Zapisz wszystko”.
- Schemat v6: przeniesienie (`transfer`) może zaczynać i kończyć się na dowolnym koncie, puli (@savings/@ing/@zr) i koncie rotacyjnym. Skutki: konto realne zmienia saldo; konto rotacyjne zmienia bazę (`rotatingBalance` liczy przeniesienia jak wpłatę/wypłatę); pula nie ma własnego salda (liczy się z „Ustaw salda”). Pula → pula jest odrzucana (nic by nie zmieniło). Przeniesienia nie są przychodem ani wydatkiem i nie ruszają „do rozdysponowania”. „Razem” rośnie o kwotę przeniesienia na konto rotacyjne/osobne do czasu aktualizacji salda banku (ta sama zasada co OKO → osobne). Formularz: listy rozwijane z grupami (`endpointGroups`).
- Wydatek z konta (`spend`) może iść z dowolnego konta, puli (@savings/@ing/@zr) i konta rotacyjnego (lista z grupami w „Wpisy”). Dla puli i rotacyjnych opis jest obowiązkowy, brak podkategorii i tagu karty (`cleanTransaction`). Skutki: konto rotacyjne – saldo spada od razu (`rotatingBalance`, zdarzenie `spend`); pule – tylko statystyki (`spendByAccount`, arkusz roku, podsumowanie), saldo banku nadal z „Ustaw salda”. To nie jest płatność kartą, więc nie trafia do „do wyjaśnienia” (`canBeCardPayment`).
- Arkusz roczny nie jest już na pasku nawigacji (4 pozycje: Dodaj, Konta, Statystyki, Więcej): jest stroną w „Więcej” (`PAGES` w app.js, `LINKS` w more.js); adres `#sheet` działa, „Więcej” pozostaje podświetlone.
- „Stan konta” w „Wpisy” (typ `setbalance`): wpisuje kwotę, która już jest na koncie (wirtualnym, fizycznym, rotacyjnym; także 0 i ujemną) od wybranego dnia. Nie jest przychodem ani wpłatą, nie wchodzi do statystyk (`monthStats` pomija `setbalance`) ani do „do rozdysponowania”. Oszczędności/ING/ŻR: „Salda i waluty”. Zbiorczo wszystkie konta: „Ustaw salda” w „Konta i kategorie”.
- „Więcej → Wpisy” to pełna historia wszystkich kont i rodzajów wpisów: filtry (miesiąc / „Cała historia”, rodzaj, konto, kto), edycja i usuwanie każdego wpisu (także „Stan konta”), 100 wpisów na stronę z „Pokaż kolejne”. Na telefonie lista to karty (CSS w mobile.css, bez przewijania w bok).
- "Konta i kategorie" (route `manage`) is compact: every account/category is a collapsed `<details class="fold">` row (icon, name, balance/limit); tap opens the edit form. "+ Dodaj konto" / "+ Dodaj kategorię" sit at the top of their sections, "Ustaw salda" is a collapsed panel. Open state lives in `ui.manageOpen` (survives re-renders); a newly added row opens and scrolls into view. E2E helpers open all `details.fold` on `manage`.
- Statystyki: section "Wydane z kont wirtualnych w okresie" (`views/periodSpend.js`, `virtualSpendReport` in `core/report.js`) – per virtual account (OKO/ING) spending in a report period, with sub-category rows and totals on OKO / ING (amount to move by hand from savings to the rotating account). Shares the period select with the rotating-card report. The period start day is `settings.reportDay` (1–28, default 10; Ustawienia → "Miesiąc rozliczeniowy"); `reportDay(state)` is the single source, all period helpers take `day`. Schema version is now 7 (reportDay); changing the day also moves the rotating-balance periods (history recalculated consistently).
- Adam ING is an everyday account in another bank, not savings: `SPECIAL_TARGETS['@ing'].saving = false`, `SAVINGS_TARGETS` (model.js) lists the real savings pools (OKO savings, ŻR). "Odłożone z przychodów" (Statystyki, podsumowanie roku) no longer include ING; deposits to ING have their own KPI / sentence. Calculations unchanged (ING is still part of "Razem", accounts "na ING" are inside its balance).
- Paid dot: a tracked item counts only when it has an amount this month (or is already marked paid) – `obligations()` in core/subs.js; the category tile dot is green once every item with an entry is paid, no dot when nothing is owed; on "Stałe" an item without an entry shows "Brak wpisu" (neutral).
- Start screen: "Ostatnie wpisy" heading is a button (`#recent-open`, min 44 px) leading to the full history (`#entries`).
- Hiding accounts on the home screen: optional `hidden: true` on an account (schema 8; checkbox "Ukryj na ekranie głównym" in the account edit form). A hidden account disappears from the Dodaj tiles and the Konta grid (listed under "Ukryte konta (N)" on Konta), but is counted everywhere else (sums, "do rozdysponowania", statistics, entry forms). `hiddenOnHome()` in views/common.js: once the balance is at or below the account's alarm threshold (or negative) it is shown again, so the red alarm is never lost. Alarm threshold = per-account "Ostrzegaj poniżej (zł)".
- PWA was already in place (manifest with relative `start_url`/`scope`, so the GitHub Pages sub-path works; `sw.js` network-first for own files, cache for Firebase SDK, never caches Firestore/NBP). Added local notifications: `core/alerts.js` (`pendingAlerts`: due fixed costs + accounts at/below threshold, key per day), `notify.js` (permission, `showNotification` via the service worker, `checkNotifications`, dedupe in pref `notified`), toggle + test button in Ustawienia → "Powiadomienia" (pref `notify`, per device), check on start, on returning to the app and every 10 min while open; `notificationclick` in `src/web/sw.js` focuses the app. No push (no server) – a closed app is not woken; the calendar reminder remains for that.
- Bank balances follow entries automatically (`core/poolSync.js`): OKO / ING / ŻR = last typed value in "Salda i waluty" (snapshot stamped with `at`, schema 9) + transfers between accounts kept in different banks / physical places and purchases paid straight from a savings pool that were ADDED AFTER that save (tx.at > snapshot.at, tx.date ≤ evaluated date). Computed on the fly (nothing stored), so undo / delete / edit stay consistent and typing the real balance again starts over; snapshots without `at` (older data) are never adjusted. Replaced the earlier 'offer to update balances' dialog, which wrote values and drifted when a transfer was undone or deleted. Known limit: editing an old transfer does not re-stamp it.
- Wpisy: after adding a deposit / purchase / transfer / balance setting the toast shows a short "Stan po: …" with the balance of every touched account (and the bank balance that moved) – `core/afterBalances.js`; only in the Wpisy form, not in quick entries on the home screen.
