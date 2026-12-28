# HomeGym

A web app for training at home, in Romanian. It runs on a computer of your own; you open it from your phone or tablet, and your log stays with you.

- 222 exercises with instructions, filtered by the equipment you have
- a session for today: ordered by dragging, run one exercise after another
- sets, weights that your plates can really make, times and rests, also while the computer can't be reached
- progress, records, and the muscles you worked, on a 3D body
- optionally, suggestions from Claude

**Do not put it on the internet. The app has no login: whoever can open its address can read, change and delete the whole log.** By itself it answers only on the computer it runs on. To reach it from a phone use a private network, such as [Tailscale](https://tailscale.com), or a proxy that asks who you are.

What it needs: [Node.js](https://nodejs.org) 24, or 22 from 22.18, and [Git](https://git-scm.com), on Windows 11 or Linux. For suggestions also [Claude Code](https://code.claude.com), signed in with an account of yours; without it, simple rules answer.

```sh
git clone https://github.com/alinescu16/homegym.git
cd homegym
npm ci
npm run build
npm start
```

Then open <http://localhost:4321>. The log is in `data-local`, inside this folder: never delete the folder. For an app that starts by itself follow the instructions below.

The exercise videos are on the branch `media`: write `MEDIA_DIR=media` in `.env`, then `npm run update-media`. They, and the body in the app, are made from [human-muscle-rig](https://github.com/robin38n/human-muscle-rig) © 2026 Robin Neubauer, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), changed, adapted from BodyParts3D © The Database Center for Life Science, CC BY 4.0. See [THIRD-PARTY.md](THIRD-PARTY.md).

The code is under the [MIT licence](LICENSE); the body and the videos are not, see above.

Claude is a trademark of Anthropic, which has no part in this project; its mark is from [simple-icons](https://github.com/simple-icons/simple-icons) (CC0).

For who changes the code: [AGENTS.md](AGENTS.md).

---

# Instrucțiuni în română

Aplicația rulează pe un calculator al tău, o deschizi și de pe telefon sau tabletă, iar jurnalul rămâne la tine.

**Nu o pune pe internet: nu are parolă, așa că oricine îi poate deschide adresa poate citi, schimba și șterge jurnalul.**

**Jurnalul e în `data-local`, în folderul aplicației. Nu șterge niciodată folderul și nu clona peste el.**

Comenzile de mai jos sunt pentru **Command Prompt** (`cmd`) din Windows, deschis în folderul aplicației. Pentru Linux vezi [mai jos](#linux).

## Instalare

1. Instalează [Node.js](https://nodejs.org) (versiunea LTS: 24, sau 22 de la 22.18) și [Git](https://git-scm.com).
2. Cu un nume de folder care nu există încă:

   ```bat
   git clone https://github.com/alinescu16/homegym.git
   cd homegym
   powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
   ```

3. Prima dată aplicația are o sală obișnuită: bară de 20 kg, discuri, gantere, bancă. Pune ce ai tu în Setări.

Aplicația e la <http://localhost:4321> și pornește singură când intri în Windows. Instalarea nu cere drepturi de administrator și o poți rula din nou oricând.

## Pornire și oprire

```bat
npm run launch
npm run stop
```

## Telefon și tabletă

1. Instalează [Tailscale](https://tailscale.com/download) pe calculator, pe telefon și pe tabletă, cu același cont.
2. Pe calculatorul pe care rulează aplicația, o singură dată: `tailscale serve --bg 4321`
3. Vezi adresa cu `npm run address`. Are forma `https://calculator.….ts.net`. Merge doar pe dispozitivele tale.
4. Deschide adresa în Chrome, apoi meniul ⋮ și „Adaugă pe ecranul principal”.

Când calculatorul doarme, telefonul nu ajunge la el. Ca să nu adoarmă la priză: `powercfg /change standby-timeout-ac 0`

## Actualizare

Ia versiunea cea mai nouă din GitHub:

```bat
powershell -ExecutionPolicy Bypass -File scripts\update.ps1
```

Sau dintr-un pachet făcut cu `git bundle create homegym.bundle HEAD <ramura>`, cu calea lui la sfârșit: `scripts\update.ps1 homegym.bundle`.

Dacă versiunea nouă nu pornește, revine singură cea veche. Jurnalul e copiat înainte.

## Copii și restaurare

În fiecare zi se face o copie în `data-local\backups`. O poți face și din aplicație: Setări, Date și copii.

**Pune copiile și pe alt disc sau pe alt calculator**: scrie în `.env`, fără ghilimele, `BACKUP_DIR=\\PC\Copii\HomeGym`, apoi oprește și pornește aplicația.

Ca să te întorci la o copie:

```bat
npm run stop
npm run restore -- data-local\backups\homegym-2026-12-25.db
npm run launch
```

Ce era înainte se păstrează în `data-local\backups`, cu numele `before-restore-…`.

## Jurnalul vechi

Cu aplicația pornită, vezi întâi ce s-ar adăuga, apoi scrie:

```bat
npm run import-log -- jurnal.md
npm run import-log -- jurnal.md --write
```

Pentru un nume necunoscut adaugă `--map "Numele din jurnal=id"`. O poți rula de mai multe ori: nu adaugă nimic de două ori și nu schimbă ce ai corectat în aplicație.

## Poze și videoclipuri noi

Scrie întâi în `.env` folderul lor: `MEDIA_DIR=media`. Aplicația poate rămâne pornită. Cele din GitHub, apoi cele dintr-o arhivă:

```bat
npm run update-media
npm run update-media -- arhiva.zip
```

## Linux

Instalează Node.js și Git, apoi `git clone`, `npm ci` și `npm run build`, ca mai sus. Aplicația rulează ca serviciu systemd al utilizatorului, cu numele `homegym`, în `~/.config/systemd/user/homegym.service`:

```ini
[Unit]
Description=HomeGym
StartLimitIntervalSec=0

[Service]
WorkingDirectory=/calea/spre/gym
Environment=NODE_ENV=production
ExecStart=/calea/spre/node scripts/start.mjs
Restart=always
RestartSec=5
TimeoutStopSec=20

[Install]
WantedBy=default.target
```

`systemctl --user enable --now homegym` o pornește, iar `loginctl enable-linger` o ține pornită și după repornirea calculatorului.

`npm run launch`, `npm run stop` și restaurarea de mai sus merg la fel. Actualizarea, din GitHub sau dintr-un pachet:

```sh
npm run update
npm run update -- ~/homegym-nou.bundle
```

Versiunea nouă se construiește alături, cât timp cea veche merge, iar aplicația se oprește doar câteva secunde. Jurnalul e copiat înainte. Dacă versiunea nouă nu răspunde, revine singură cea veche. Nu rămân foldere vechi. Erorile: `journalctl --user -u homegym`.

## Alt calculator

1. Pe cel vechi: Setări, Date și copii, „Descarcă baza de date”. Copiază fișierul pe cel nou.
2. Pe cel nou fă instalarea, apoi restaurarea, cu fișierul copiat.

## Dezinstalare

```bat
powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1
```

Oprește aplicația și pornirea ei cu Windows. Jurnalul rămâne.

## Dacă ceva nu merge

- Jurnalul de erori e în `data-local\logs\homegym.log`.
- Setările sunt în `.env`; `.env.example` le explică.
- Nu pune `DATA_DIR` în OneDrive: sincronizarea poate strica baza de date.
- Dacă nu vrei ca numele contului tău din Windows să ajungă la Claude odată cu calea folderului, pune `DATA_DIR` în afara `C:\Users\<nume>`.
