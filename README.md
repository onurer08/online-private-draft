# Online Private Draft (OPD)

[![Release v1.0.1](https://img.shields.io/badge/release-v1.0.1-B8FF2C?style=for-the-badge&logo=github&logoColor=080A0D)](https://github.com/onurer08/online-private-draft/releases/latest)
[![Platform](https://img.shields.io/badge/EA%20SPORTS%20FC%2027-PC-171D24?style=for-the-badge)](https://github.com/onurer08/online-private-draft/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-171D24?style=for-the-badge)](LICENSE)

> One day my friend and I got bored of playing regular 1v1s and decided to queue into Ultimate Draft at the exact same time. We built our squads, set everything up, and all that was left was hitting search together — we pressed it at the exact same second and still got matched against completely different people. Instead of dropping this damn game that never improves year after year, I decided to take matters into my own hands and had AI build this app so I could actually have fun with my friends. I figured I'd share it so everyone can try it out too — honestly, I think it turned out pretty damn good.

---

## Download

Grab the portable single-file **`OPD.exe`** from the **[Latest Release](https://github.com/onurer08/online-private-draft/releases/latest)** — no installer needed.

> **Windows SmartScreen note:** Since `OPD.exe` is an unsigned indie open-source executable, Windows may show *"Windows protected your PC"*. Click **More info → Run anyway**. First launch takes a few seconds while the portable binary unpacks.

---

## What It Does

- **Serverless P2P Online Lobbies:** Create a private room (`OPD-XXXX`) and play with **2–8 friends** over WebRTC — no accounts, no central game server.
- **1v1 Friendly & Knockout Tournaments:** Play quick 1v1s or full single-elimination brackets (with optional 3rd-place match), view scores right in **Match History**, and click any match to inspect both drafted 23-man squads side by side.
- **Local / Couch Play:** Run a 1P solo test or 2–8P hotseat draft on one PC (works great with Parsec / Steam Remote Play too).
- **Async No-Timer Draft:** Draft a full 23-man men's gold squad (75+ Europe & 80+ MLS/Saudi) at your own pace with zero duplicate players across players and live squad spectating.
- **Synchronized PES-Style Trade Round:** Step-by-step synchronized steal, protect, and swap rounds with keyboard and controller combo shortcuts in both Online and Local lobbies.
- **Safe Non-Destructive Squad Export:** Automatically reads your FC 27 `SquadOnline` (or `Squads`) database read-only, writes `Squads_OPD_01`, and syncs the exact same SHA-256 verified file to everyone in the room.
- **Full Gamepad & Keyboard/Mouse Support:** Navigate every menu, draft card, and trade pick with a PlayStation or Xbox controller.

---

## How to Play

### 1. Launch OPD & Create or Join a Room

Open `OPD.exe`, pick your nickname, and OPD will automatically detect your **EA SPORTS FC 27** squad database.

- Click **Create Room** to host an online lobby and get a shareable **`OPD-XXXX`** room code.
- Or paste a friend's code into **Join Room** and hit **Connect**.
- Playing on one PC or via Parsec? Choose **Local / Couch Play**.

![OPD Home Screen](docs/screenshots/01-home.png)

---

### 2. Set Match Rules & Pick Your Club

Inside the lobby, the host configures the session (**1v1 Friendly** or **Knockout Tournament**, **Live Squad Spectating**, and optional **Trade Round**). Every player picks the club badge and kits they want to wear using the FC 27-style league & club selector (or hits **Randomise**), then the host clicks **Start Draft**.

![OPD Lobby Screen](docs/screenshots/02-lobby.png)

---

### 3. Draft Your 23-Man Squad

Lock in your formation, choose your **Captain** from a superstar 5-card offer, and click through every position on your pitch, bench (7), and reserves (5) to build your 23-man squad.

There's **no timer** — everyone drafts at their own pace, no two players can draft the same card, and you can click any friend in the **Live Spectating** panel to watch their squad take shape. Once all 23 slots are filled, hit **Ready**.

![Choose Captain 5-Card Offer](docs/screenshots/03-draft-offer.png)

![Draft Squad Pitch](docs/screenshots/04-draft-squad.png)

---

### 4. Trade Round *(Optional)*

If the host turns on **Trade Round** in the lobby, once everyone finishes drafting you'll jump into a quick, step-by-step synchronized secret swap inspired by PES's Random Selection Match (everyone finishes each step before advancing to the next):

1. **Target:** Choose one player you want to steal from your opponent's squad.
2. **Protect (1):** Secretly protect one player in your own squad so your opponent can't steal them.
3. **Unwanted:** Pick one player from your squad to send over if your opponent tries to steal someone you protected.

You can pick by clicking or using the quick controller / keyboard shortcut combos shown on each card. Then both sides reveal their picks at the same time — if your target wasn't protected, they're yours; if they were protected, you receive their unwanted player instead.

Not sure how the Trade Round works? Watch this quick clip to see it in action: **[PES Random Selection Trade Guide (YouTube)](https://youtu.be/hKM1rjUIs-M?t=114)**

---

### 5. Sync & Load the Squad in EA SPORTS FC 27

As soon as everyone is ready, OPD exports **`Squads_OPD_01`** straight into your FC 27 `settings` folder and automatically syncs the exact same file to every player in the lobby.

![Export and Squad Sync](docs/screenshots/05-sync.png)

Now switch to **EA SPORTS FC 27**:

1. Go to **Settings → Profile → Load Squads** and select **`OPD_01`**.
2. Enter **Online Friendly** or **Kick-Off** and press **`Y` / `Triangle`** to turn **Live Form OFF** and switch to **Custom / Current Squads**.
3. Pick the clubs you chose in the OPD lobby and play! *(Rule reminder: don't change your drafted formation during the match.)*
4. When you're done playing, use **Clean OPD Squads** from the OPD home screen to delete only OPD-generated draft files — your original FC 27 saves are never touched.

---

## Troubleshooting

- **FC 27 stuck loading or using old cache?** Close FC 27 and click **Settings → Clear FC 27 Runtime Cache** inside OPD (only removes temporary cache folders; never touches your saves or settings).
- **Friend can't connect due to strict NAT?** Add an optional TURN server in **Settings**, or play via **Local / Couch Play** + Parsec / Steam Remote Play using the exact same synced squad file.
- **Found a bug?** Open an issue on GitHub and include what happened / screenshots so it can be fixed.

---

## Build From Source

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run build:win
```

---

## Disclaimer & License

Unofficial open-source community project — not affiliated with or endorsed by Electronic Arts Inc.  
Released under the **[MIT License](LICENSE)**.
