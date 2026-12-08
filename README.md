# potok tamnica

<p align="center"><img src="logo/logo.svg" alt="Tamnica" width="560"></p>

Tamnica za družinu: kooperativna akciona igra na **uživo sobi** Potok aplikacije. Članovi grupe koji su tu zajedno silaze sprat po sprat, a junak pamti nivo, opremu i zlato i kad se igra zatvori. Napravljena je po šablonu [potok-vite](https://github.com/aberged/potok-vite/tree/align-alt-descriptions): Vite, TypeScript, Tailwind, daisyUI sa prefiksom `d-` i lit-html. Sve je nacrtano kodom na canvasu, bez slika.

- **Logor** je početna mapa. Tu se vide svi koji su tu, a kod **kovača** se za zlato kupuju napici i pojačava oprema. Kad svi živi stanu na **portal**, odbrojavanje traje tri sekunde i družina silazi zajedno.
- **Spratovi** se prave iz semena: sobe, hodnici, čudovišta i stepenice na dole. Družina ide dalje kad svi koji stoje stanu na stepenice. Na svakom petom spratu je **čuvar sprata**, a stepenice se otvaraju tek kad padne. Posle čuvara junak dobija novi polazak, pa sledeći silazak može da počne odatle.
- **Klase:**
  - Ratnik udara mačem u luku i mnogo podnosi. Veština Štit smanjuje štetu i privlači čudovišta.
  - Strelac gađa strelama izdaleka. Veština Kiša strela ispaljuje celu lepezu strela.
  - Vidar baca vatrene kugle koje prže sve oko sebe. Veština Isceljenje vraća život njemu i svima blizu.
- **Čudovišta:** puzavac, šišmiš, kosturski strelac, vrač i čuvar sprata. Jačaju sa spratom i sa veličinom družine.
- **Napredak:**
  - Ima 30 nivoa, a veština jača na nivoima 3, 6 i 10.
  - Iskustvo od svakog ubistva dobija svako ko je na spratu.
  - Plen je lični: svaka strana sama baca kockice, pa nema otimanja.
  - Bolja oprema se odmah uzme, a slabija proda.
- **Pad:** na nula života junak padne. Saigrač koji dve sekunde drži radnju pored njega podiže ga sa trećinom života. Ako padnu svi, družina se vraća u logor. Iskustvo, zlato i oprema ostaju.
- **Junaci grupe** pokazuju najdublje spratove i pobeđene čuvare, i onima koji dođu kasnije.

## Kontrole

- **Tastatura i miš**, kad se klikne u igru:
  - WASD ili strelice za kretanje;
  - miš nišani, a levi klik (ili J) napada;
  - razmak, desni klik ili K je veština;
  - Q ili 1 pije napitak;
  - E ili F je radnja: kovač, spomenik junacima, podizanje palog.
- **Telefon:** levi palac je džojstik, a dugmad desno napadaju, piju napitak i rade radnju. Napad bez nišana gađa najbliže čudovište.

Ceo ekran radi na webu. Potokova aplikacija za telefon ga odbije, i igra tada ostaje u okviru.

## Kako igra koristi sobu

Soba ništa ne čuva i nema server koji bi vodio igru, pa svaka strana vodi svoj deo:

- **Svog junaka vodi svaka strana sama.** Pomera ga 60 puta u sekundi, a stanje (gde je, život, klasa, nivo, sprat) javlja sa `broadcast` 10 puta u sekundi dok se kreće, inače jednom u sekundi. Udarci, hici, isceljenje i podizanje palog idu u istoj poruci. Limit je 60 poruka u sekundi po strani, ali svaka isporuka košta server, pa igra šalje koliko treba, a ne koliko sme.
- **Čudovišta i igru vodi domaćin**: član sa najmanjim `profile_id` u poslednjem `onPresence`. Svaka strana to izračuna iz iste liste. Domaćin pomera čudovišta i šalje snimak budnih 10 puta u sekundi, zajedno sa onim što su uradila (udarac, hitac, udar po površini, pad). Igru (faza, sprat, seme, odbrojavanje) šalje pri svakoj promeni i ponavlja je svake sekunde.
- **Sprat je isti kod svih** jer ga svaka strana sama napravi iz semena koje šalje domaćin, sa istim početnim čudovištima. Snimak zato nosi samo ono što se menja.
- **Ko je koga pogodio** odlučuje onaj ko je udario, a domaćin samo oduzme život. Štetu po junaku računa njegova strana: sama proverava hitce i udarce čudovišta prema sebi, pa i svoj oklop i štit.
- **Kad domaćin ode**, domaćin postaje sledeći najmanji `profile_id`. On već ima poslednji snimak i nastavlja isti sprat sa istim čudovištima. Nov domaćin bez igre sekund i po čeka staru i za to vreme ne šalje ništa.
- **Više strana istog profila**: igra najnovija strana, a starija pokazuje „Igraš u drugom prozoru“ i dugme „Igraj ovde“.
- **Strana koja nije na ekranu izlazi iz sobe** (`leaveLive`), a kad se vrati, ulazi opet. Pre izlaska sačuva junaka.
- **Sadržaju poruke se ne veruje.** Potok jamči pošiljaoca, a `data` je ono što je druga strana poslala: brojevi se proveravaju i seku, a poruka nekoga ko nije u sobi se ne gleda.

Šest igrača šalje oko 70 poruka u sekundi, a domaćin najviše oko 25.

## Šta se čuva

- **Junak** je u ličnoj memoriji (`setPersonal("lik", …)`): za svaku klasu nivo, iskustvo, zlato, napici, oprema, polazak i najdublji sprat. Vidi je samo igrač. Upisuje se najviše svakih deset sekundi dok se menja, a odmah na nov nivo, opremu, kupovinu, povratak u logor i zatvaranje strane. Pri čitanju se sve proverava i seče.
- **Podvizi** su vrednosti `{kind: "tamnica-podvig", sta, run, sprat, klasa, nivo}`. Igrač upiše jednu kad siđe dublje nego ikad (od drugog sprata naniže), a domaćin jednu za celu družinu kad padne čuvar, sa spiskom družine. Ako su dve strane na trenutak mislile da su domaćin, isti čuvar se pokaže jednom.

Junak je saradnički: igrač može sam da prepravi svoj zapis, a server ne može da sudi. Igra je za grupu koja igra zajedno, ne za takmičenje sa strancima.

Igru igraju samo članovi grupe. Gost dobija „Prijavi se da igraš“, a član koji nije u grupi poruku da igraju samo članovi. Podvizi su obične vrednosti, koje sme da upiše svaki član, pa ne trebaju pravila kolekcija: igra radi odmah u svakoj grupi.

## Brzi start

```sh
npm install
npm run dev      # lokalno, na portu 5183, uz dev mock potok API-ja
npm test
npm run build    # tsc + vite build → dist/potok-build.html
```

U dev mock-u uživo soba su kartice istog pregledača. Otvori `/`, `/?viewer=member` i `/?viewer=reader` jednu pored druge: to su tri igrača. Sa `?bot=1` kartica igra sama (bori se, podiže pale i ide ka stepenicama), pa se družina može probati i u jednom pregledaču. `?class=warrior`, `archer` ili `healer` odmah bira junaka.

Objavljivanje: u grupi otvori **Uredi grupu**, na kartici **Opis** uključi **Opis je aplikacija (API)**, klikni **Otpremi ZIP**, izaberi `dist/potok-build.html` i sačuvaj.

## Jezici

Stranica Potoka upisuje jezik u `<html lang>` okvira: `sr`, `sr-Cyrl` ili `en`. Reči su u `src/i18n.ts`. Srpski je referenca, a ćirilica se računa iz njega i važi samo za reči aplikacije, nikad za imena igrača ni tastere.

U dev režimu jezik se bira sa `?lang=en` ili `?lang=sr-Cyrl`.

## Struktura

| Fajl | Šta je |
|---|---|
| [index.html](index.html) | koren aplikacije i opis za karticu linka, koji mora da bude u `<body>` |
| [src/main.ts](src/main.ts) | ulaz |
| [src/app.ts](src/app.ts) | petlja igre: junak, svet, soba, čuvanje i crtanje |
| [src/net.ts](src/net.ts) | uživo soba: ko je tu, šta se šalje i prima, domaćin, strane istog profila |
| [src/protocol.ts](src/protocol.ts) | oblik poruka i njihova provera |
| [src/game.ts](src/game.ts) | faze igre i šta domaćin odlučuje: silazak, stepenice, povratak, pad družine |
| [src/dungeon.ts](src/dungeon.ts) | logor i spratovi iz semena, zidovi, sudari, put kroz hodnike |
| [src/monsters.ts](src/monsters.ts) | vrste čudovišta i lov koji vodi domaćin |
| [src/hero.ts](src/hero.ts) | klase, veštine, nivoi, oprema i čitanje junaka |
| [src/combat.ts](src/combat.ts), [src/loot.ts](src/loot.ts) | udarci i hici, lični plen |
| [src/world.ts](src/world.ts) | ono što strana zna o mestu na kom je: čudovišta, hici, plen, viđeni deo mape |
| [src/player.ts](src/player.ts) | svoj junak: kretanje, napad, veština, napitak, pad i podizanje |
| [src/render.ts](src/render.ts), [src/paint.ts](src/paint.ts) | canvas: mapa, svetlo i magla, junaci, čudovišta, brojevi, mala mapa |
| [src/input.ts](src/input.ts) | tastatura, miš, džojstik i dugmad |
| [src/hud.ts](src/hud.ts) | traka, život, kovač, junak i junaci grupe (lit-html) |
| [src/feats.ts](src/feats.ts) | podvizi u vrednostima |
| [src/i18n.ts](src/i18n.ts) | reči |
| [src/rng.ts](src/rng.ts), [src/geometry.ts](src/geometry.ts) | seme i nasumičnost, tačke i uglovi |
| `src/*.test.ts` | vitest testovi; `net.test.ts` igra sobu sa više strana u jednom procesu |
| [src/dev-tools.ts](src/dev-tools.ts), [src/dev-theme.css](src/dev-theme.css) | samo za dev: jezik, bot, `window.tamnicaDebug()` i `window.tamnicaDev` |
| [src/potok.ts](src/potok.ts), [src/potok-dev.ts](src/potok-dev.ts), [vite.config.ts](vite.config.ts) | iz šablona (potok-vite ddf572f), bez izmena |
| [logo/](logo/) | logo: ikona za sliku grupe i natpis latinicom i ćirilicom, u SVG-u i PNG-u; nije deo build-a |

## Licenca

MIT, vidi [LICENSE](LICENSE).

Build nosi i licence koda koji pakuje: pun tekst licence lit-html-a (BSD-3-Clause) na vrhu skripte, a u CSS-u napomene Tailwind CSS-a i daisyUI-ja (MIT).
