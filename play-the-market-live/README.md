# Play the Market Live

A party-game version of **Play the Market**, the stock market card game. The TV shows the price
board, the Market cards and the bell; everyone plays from their own phone: their hand of Action
cards, their cash and shares, and the buy and sell buttons. Up to 8 players, plus computer traders
to fill seats. It works like Jackbox: open the game on the TV, players go to the website on their
phones and type the room code.

Plain HTML, CSS and JavaScript. No build step, no server to run: it is hosted free on GitHub Pages.

## Play

1. **On the TV:** open `host.html` (in the Fire TV app, the Silk browser, or a laptop plugged into the TV).
   It shows a four-letter room code and a QR code.
2. **On each phone:** scan the QR code, or go to the site and type the room code and a name.
3. The **first player to join runs the menu**: they pick the number of computer traders, the length of
   trading windows and the rule options, then tap **Start**.
4. Each day the TV deals the Market cards, everyone picks an Action card on their phone at the same time,
   then everyone trades at once. The first player has a **Next** button to skip ahead, and can let the
   computer play for someone who has stepped away.

If a phone locks or reloads, opening the same link again puts that player back in their seat.

## Put it on GitHub Pages

1. Create a repository named `play-the-market-live` on GitHub.
2. Upload everything in this folder to the root of the repository (keep the folders), or push it:

   ```
   git init
   git add .
   git commit -m "Play the Market Live"
   git branch -M main
   git remote add origin https://github.com/benjamingensler/play-the-market-live.git
   git push -u origin main
   ```

3. In the repository go to **Settings > Pages**, set **Source** to **Deploy from a branch**, pick **main**
   and **/ (root)**, and save.
4. After a minute or two:
   - Phones: `https://benjamingensler.github.io/play-the-market-live/`
   - TV: `https://benjamingensler.github.io/play-the-market-live/host.html`

If you use a different repository name, also change `GAME_URL` in `firetv/app/build.gradle`.

## Fire TV

**Quickest:** open the **Silk Browser** on the Fire TV and go to the `host.html` address above.

**As an app on the home screen:**

1. Pushing this repository runs the **Build Fire TV app** workflow (see the **Actions** tab). When it
   finishes, the APK is on the **Releases** page under *Fire TV app (latest build)*. You can also run the
   workflow by hand from the Actions tab.
2. On the Fire TV, turn on developer options: **Settings > My Fire TV > About**, then click your device
   name 7 times. Then **Settings > My Fire TV > Developer options > Install unknown apps**.
3. Install the free **Downloader** app from the Amazon Appstore and allow it to install unknown apps.
4. In Downloader, enter
   `https://github.com/benjamingensler/play-the-market-live/releases/download/firetv-latest/play-the-market-firetv.apk`
   and install it.
5. **Play the Market** now appears in your apps. It opens the TV screen full-screen.

The app is a full-screen web view of `host.html`, so updates to the website show up in the app
without reinstalling it.

## How it works

| File | What it does |
| --- | --- |
| `index.html`, `js/play.js`, `css/phone.css` | The phone controller: join screen, menu, hand, choices, trading |
| `host.html`, `js/host.js`, `css/tv.css` | The TV: lobby with room code and QR, price board, banners, standings, results |
| `js/engine.js` | The rules: Market and Action cards, trading, computer traders, the eight-day flow. Runs on the TV only |
| `js/data.js` | Shared data: sectors, starting prices, both Market decks, Action card text, settings |
| `js/net.js` | The connection between the TV and the phones |
| `css/cards.css` | Card faces and colours shared by the TV and phones |
| `firetv/` | The Fire TV app (Android, Java) |
| `.github/workflows/firetv-apk.yml` | Builds the Fire TV app and publishes the APK |

- **The TV is in charge.** The rules engine runs only on the TV. Phones send requests (play this card,
  buy 10 AI, I'm done) and the TV checks each one against the rules before applying it, then sends every
  phone its own view: public prices and standings plus that player's private hand and choices.
- **Connection.** The phones connect straight to the TV with WebRTC through [PeerJS](https://peerjs.com/).
  PeerJS's free public server only introduces the devices to each other; game messages go directly between
  them. The TV registers under a name built from the room code.
- **Waiting for players.** Each question to a phone is a JavaScript `Promise` that resolves when the
  answer arrives (`ask()` in `engine.js`), so the day reads as a straight `async` sequence in `playDay()`.

## Test without phones

Add `?local=1` to both addresses and open them as tabs in one browser: the TV in one tab, each "phone"
in its own tab. They talk through `BroadcastChannel` instead of the network.

```
python3 -m http.server 8000
# TV:     http://localhost:8000/host.html?local=1
# Phones: http://localhost:8000/?local=1   (one tab per player)
```

## Known limits

- PeerJS's public server is free and usually reliable, but it can be busy. If phones cannot join,
  reload the TV for a new room code.
- On some strict networks (some workplace or school Wi-Fi) devices cannot connect directly. Home Wi-Fi
  and phones on mobile data normally work.
- Reloading the TV page ends the game in progress.
- Not included: the optional Volatility Meter and trades between players.
