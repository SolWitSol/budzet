# Jak wysłać ikony kont

**Format: SVG – najlepiej.** Nic więcej nie trzeba upraszczać, resztę robi narzędzie importu.

Wymagania (żeby ikona mogła zmieniać kolor razem z kontem):
- jedna ikona = jeden plik `.svg`, **jednokolorowa** (kolor w pliku nie ma znaczenia, aplikacja i tak ustawi kolor konta),
- **kwadratowy** obraz (np. 24×24, 48×48, 512×512) z atrybutem `viewBox`,
- tylko proste kształty (path, circle, rect, line, polygon…); bez osadzonych zdjęć, czcionek/tekstu, gradientów i cieni (tekst zamień na krzywe),
- **nazwa pliku = nazwa konta**, np. `Auto.svg`, `Jedzenie.svg`, `Zdrowie.svg`, `Wolne środki Adam.svg` – konto o takiej nazwie dostanie ikonę automatycznie; inne ikony pojawią się w wyborze ikony w edycji konta.

Można wysłać wiele plików naraz. Jeśli masz tylko PNG/JPG albo opis („chcę kłódkę”) – też się da, narysuję ją jako SVG, ale SVG jest najprostsze.

Ręcznie (dla porządku): wrzuć pliki do `src/icons/`, uruchom `node tools/import-icons.mjs`, potem `node build.mjs`. Plik, który nie spełnia wymagań, jest pominięty z komunikatem, co poprawić.
