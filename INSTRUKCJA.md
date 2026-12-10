# Budżet domowy online – instrukcja krok po kroku

Na końcu będziecie mieli aplikację pod adresem **https://solwitsol.github.io/budzet/**.
Oboje logujecie się swoim kontem Google i widzicie te same dane na telefonach i komputerze.
Aplikacja działa też bez internetu, a zmiany wysyła sama, gdy internet wróci.

Całość zajmuje około 20 minut i jest za darmo (darmowy plan Firebase „Spark” w zupełności wystarczy).
Nikomu nie podajesz żadnego hasła. Kod aplikacji jest już wgrany do repozytorium SolWitSol/budzet.

Do przygotowania:
- adres Gmail Adama i adres Gmail Ady (tymi kontami będziecie się logować);
- komputer z przeglądarką (Chrome, Edge lub Firefox).

---

## Część 1. Firebase (miejsce na wspólne dane)

### 1.1. Utwórz projekt
1. Wejdź na **https://console.firebase.google.com** i zaloguj się kontem Google (np. Adama).
2. Kliknij **Utwórz projekt** (albo „Dodaj projekt”).
3. Nazwa: `budzet-domowy` → **Dalej**.
4. Google Analytics: **wyłącz** (niepotrzebne) → **Utwórz projekt** → poczekaj → **Dalej**.

### 1.2. Włącz logowanie przez Google
1. W menu po lewej: **Kompilacja → Authentication** (czasem „Uwierzytelnianie”) → **Rozpocznij**.
2. Zakładka **Metoda logowania** → wybierz **Google**.
3. Przełącz na **Włącz**, w polu „Adres e-mail pomocy” wybierz swój adres → **Zapisz**.
4. Zakładka **Ustawienia → Autoryzowane domeny** → **Dodaj domenę** → wpisz:
   ```
   solwitsol.github.io
   ```
   → **Dodaj**. (Bez tego logowanie pokaże błąd „unauthorized-domain”).

### 1.3. Utwórz bazę danych
1. W menu po lewej: **Kompilacja → Firestore Database** → **Utwórz bazę danych**.
2. Lokalizacja: **europe-central2 (Warszawa)** albo **eur3 (Europe)**. Tego potem nie da się zmienić, ale obie są dobre.
3. Tryb: **Tryb produkcyjny** → **Utwórz**.

### 1.4. Ustaw reguły bezpieczeństwa (najważniejszy krok)
Reguły sprawiają, że dane widzicie tylko Wy dwoje. Nawet ktoś, kto zna adres aplikacji, nic nie odczyta.

1. Otwórz aplikację **https://solwitsol.github.io/budzet/** → menu **Więcej → Chmura i kopie zapasowe** → rozwiń **Generator reguł bezpieczeństwa Firestore**.
2. Wpisz adres Gmail Adama i adres Gmail Ady → **Utwórz reguły** → **Kopiuj**.
   (Adresy nie są nigdzie zapisywane, generator tylko składa tekst).
3. W Firebase: **Firestore Database → zakładka Reguły**. Zaznacz cały istniejący tekst, usuń go i wklej skopiowane reguły.
4. Kliknij **Opublikuj**.

> Bez generatora: otwórz plik `docs/firestore.rules` z repozytorium, zamień dwa przykładowe adresy na Wasze (małymi literami) i wklej całość.

### 1.5. Zarejestruj aplikację i skopiuj konfigurację
1. Kliknij **zębatkę** obok „Przegląd projektu” → **Ustawienia projektu**.
2. Na dole, w sekcji **Twoje aplikacje**, kliknij ikonę **`</>`** (Sieć / Web).
3. Nazwa: `budzet` → **nie** zaznaczaj „Firebase Hosting” → **Zarejestruj aplikację**.
4. Pokaże się kod z fragmentem podobnym do tego:
   ```js
   const firebaseConfig = {
     apiKey: "AIzaSy...",
     authDomain: "budzet-domowy-1234.firebaseapp.com",
     projectId: "budzet-domowy-1234",
     storageBucket: "budzet-domowy-1234.firebasestorage.app",
     messagingSenderId: "123456789",
     appId: "1:123456789:web:abc123"
   };
   ```
   Zostaw tę kartę otwartą. Te dane **nie są tajne**: Google projektuje je tak, żeby były w aplikacji. Dane chronią reguły z kroku 1.4.

---

## Część 2. GitHub (strona z aplikacją)

### 2.1. Wklej konfigurację do jedynego pliku ustawień
1. Wejdź na **https://github.com/SolWitSol/budzet** → folder **docs** → plik **config.js**.
2. Kliknij **ołówek** (Edit this file) w prawym górnym rogu pliku.
3. Każde `"WKLEJ_TUTAJ"` zamień na odpowiednią wartość z Firebase (zostaw cudzysłowy i przecinki). Przykład:
   ```js
   firebase: {
     apiKey: "AIzaSy...",
     authDomain: "budzet-domowy-1234.firebaseapp.com",
     projectId: "budzet-domowy-1234",
     storageBucket: "budzet-domowy-1234.firebasestorage.app",
     messagingSenderId: "123456789",
     appId: "1:123456789:web:abc123"
   },
   ```
4. `allowedEmails: []` **zostaw puste**. Repozytorium jest publiczne, więc wpisane tu adresy widziałby każdy, a reguły z kroku 1.4 i tak wpuszczają tylko Was.
5. Kliknij zielony **Commit changes…** → **Commit changes**.

### 2.2. Włącz GitHub Pages (jednorazowo)
1. Wejdź na **https://github.com/SolWitSol/budzet/settings/pages**.
2. W sekcji **Build and deployment** → **Source** wybierz **Deploy from a branch**.
3. **Branch:** wybierz `main`, obok folder **`/docs`** → **Save**.
4. Po 1–2 minutach odśwież tę stronę: na górze pojawi się „Your site is live at https://solwitsol.github.io/budzet/”.

Po każdej zmianie pliku (np. config.js) strona odświeża się sama w ciągu 1–2 minut.

> Krok 1.4 (generator reguł) wymaga działającej strony, więc najwygodniej zrobić najpierw 2.2, a potem wrócić do 1.4.

---

## Część 3. Pierwsze uruchomienie

1. Otwórz **https://solwitsol.github.io/budzet/** → menu **Więcej → Chmura i kopie zapasowe**.
2. Kliknij **Zaloguj przez Google** i wybierz swoje konto. Status u góry powinien pokazać **„Zsynchronizowano”**.
3. **Przeniesienie dotychczasowych danych** (tylko raz, na jednym urządzeniu):
   - w starej wersji (plik `budzet.html`): **Więcej → Chmura i kopie zapasowe → Pobierz kopię (JSON)**;
   - w wersji online: **Więcej → Chmura i kopie zapasowe → Wczytaj kopię…** → wybierz ten plik → **Zastąp**.
   Dane same pojawią się na pozostałych urządzeniach.
4. Na drugim urządzeniu (np. telefon Ady) wystarczy otworzyć adres i zalogować się kontem Ady.

### Ekran startowy i logowanie
- Po zalogowaniu **zostajecie zalogowani**: Google pamięta logowanie na tym telefonie, więc nie trzeba logować się przy każdym wejściu. Ponownie poprosi o to dopiero wylogowanie, wyczyszczenie danych przeglądarki albo bardzo długa nieaktywność.
- Przy pierwszym wejściu na telefonie wybierz **Adam** albo **Ada**: wpisy będą podpisane (zmiana w **Więcej → Ustawienia i wygląd**).
- Ekran **Dodaj**: stuknij kafelek konta albo kategorii, wpisz kwotę klawiaturą i naciśnij **Zapisz**. Przycisk **Cofnij** w komunikacie anuluje ostatni wpis.
- Limit miesięczny kategorii ustawisz przy tworzeniu kategorii albo w **Więcej → Konta i kategorie**.
- Przypomnienie o 10. dniu miesiąca: w aplikacji pojawia się pasek, a w **Więcej → Ustawienia i wygląd** możesz pobrać wydarzenie do kalendarza telefonu, które przypomni także przy zamkniętej aplikacji.

### Instalacja na telefonie (ikona jak zwykła aplikacja)
- **Android (Chrome):** otwórz adres → menu **⋮** → **Zainstaluj aplikację** albo **Dodaj do ekranu głównego**.
- **iPhone (Safari):** otwórz adres → **Udostępnij** (kwadrat ze strzałką) → **Do ekranu początkowego** → **Dodaj**.
- Adres aplikacji: https://solwitsol.github.io/budzet/ (GitHub Pages, HTTPS). Po instalacji aplikacja otwiera się bez paska przeglądarki i działa także bez internetu; po zmianie wersji sama się odświeża przy otwarciu.

### Powiadomienia
- Włączasz je osobno na każdym telefonie: **Więcej → Ustawienia → Powiadomienia → Włączone** (telefon zapyta o zgodę), przycisk „Wyślij powiadomienie testowe” sprawdza, czy działają.
- Aplikacja przypomina o opłatach stałych do zapłaty (z wpisaną kwotą, jeszcze nieodznaczonych) i ostrzega, gdy saldo konta spadnie do progu ostrzeżenia lub niżej. Raz dziennie dla danej sprawy.
- To powiadomienia lokalne, bez serwera: pojawiają się, gdy otworzysz aplikację albo jest otwarta w tle (sprawdza co 10 minut). Strona bez własnego serwera nie obudzi zamkniętej aplikacji – do tego służy przypomnienie z kalendarza (Ustawienia).
- **iPhone:** powiadomienia działają dopiero po dodaniu aplikacji do ekranu początkowego (iOS 16.4 lub nowszy) i otwarciu jej z ikony. **Android:** wystarczy Chrome; jeśli zablokowano powiadomienia dla strony, odblokuj je w ustawieniach witryny.
  Jeśli logowanie z ikony na ekranie nie zadziała, zaloguj się raz w zwykłym Safari, a potem otwórz aplikację z ikony.

---

## Jak to działa na co dzień
- Każda zmiana zapisuje się od razu na urządzeniu, a do chmury wysyła się po chwili sama.
- Bez internetu wszystko działa; status pokaże „Offline – zmiany wyślą się później”.
- Gdy oboje dodacie wpisy w tym samym czasie, zostają **wszystkie**. Gdy oboje zmienicie **ten sam** wpis, zostaje wersja wysłana później.
- Kopię zapasową JSON nadal możecie pobierać w **Więcej → Chmura i kopie zapasowe** (zalecane raz w miesiącu).
- Stary plik `budzet.html` dalej działa jako wersja awaryjna bez internetu i bez chmury.

## Gdy coś nie działa
| Co widzisz | Co zrobić |
|---|---|
| „Synchronizacja jest wyłączona, bo plik config.js nie jest jeszcze uzupełniony” | Wróć do kroku 2.1, sprawdź, czy nie zostało żadne `WKLEJ_TUTAJ`. Poczekaj 2 minuty i odśwież stronę. |
| Okno logowania pokazuje błąd `unauthorized-domain` | Krok 1.2 pkt 4: dodaj domenę `solwitsol.github.io`. |
| „Brak dostępu do chmury” | Reguły z kroku 1.4 nie zawierają adresu, którym się logujesz (albo nie kliknięto „Opublikuj”). |
| Okno logowania się nie otwiera | Przeglądarka zablokowała wyskakujące okienko: zezwól na nie dla tej strony i kliknij jeszcze raz. |
| Na telefonie stara wersja aplikacji | Zamknij aplikację całkowicie i otwórz ponownie (przy internecie). |

## Dodatkowe zabezpieczenie (opcjonalnie)
W **https://console.cloud.google.com/apis/credentials** (ten sam projekt) możesz kliknąć klucz „Browser key”, wybrać **Ograniczenia aplikacji → Witryny** i dodać `https://solwitsol.github.io/*` oraz `https://budzet-domowy-XXXX.firebaseapp.com/*` (Twój authDomain). Klucz zadziała wtedy tylko z Waszej strony. Nie jest to konieczne, bo dane chronią reguły.
