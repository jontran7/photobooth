# Phran Clan photo booth (no-server version)

A photo booth, phone upload and photo scavenger hunt for a Canon SELPHY CP1500. There is no server: each device makes the finished 4×6 print itself and sends it to the SELPHY over AirPrint (Wi‑Fi). Photos never leave the device that took them.

- `index.html`: the photo booth (iPad) and "Use my photos" (any phone)
- `hunt.html`: the photo scavenger hunt (guests' phones). Progress is saved on the phone.

## 1. Put it online (once, about 10 minutes, works from the iPad)

Phones and the live camera need an `https://` address, so host the files for free on GitHub Pages:

1. In the Files app, tap the zip to unzip it.
2. Sign in at github.com (free account) and create a **public** repository, for example `photobooth`.
3. In the repository, choose **Add file › Upload files**, then select **all the files** from the unzipped folder (there are no subfolders) and commit.
4. Go to **Settings › Pages**. Under "Build and deployment", choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
5. After a minute or two the site is at `https://YOUR-NAME.github.io/photobooth/`. The hunt is at `https://YOUR-NAME.github.io/photobooth/hunt.html`.

To update later: upload the changed files again, and change `VERSION` in `sw.js` so devices fetch the new copy.

## 2. Set up the iPad

1. Open the site in Safari, tap **Share › Add to Home Screen**, then open it from the Home Screen. After this first visit it also works without internet.
2. Open the photo booth once and allow the camera.
3. Kiosk mode: Settings › Display & Brightness › Auto-Lock › **Never**. Settings › Accessibility › Guided Access › on, set a passcode, and set Display Auto-Lock to Never. Open the app and triple-click the top (or Home) button to start Guided Access. Keep the iPad plugged in.

## 3. Set up the printer

Put the SELPHY on the same Wi‑Fi as the iPad and phones (on the printer: Wi‑Fi settings). AirPrint finds it with no app or driver.

## Printing

Tap **Print** in the app. On iPhone and iPad, the share menu opens: choose **Print**, pick the Canon SELPHY, and keep the paper size at 4×6 / Postcard. The printer is remembered after the first print. **Use the print dialog instead** is a backup if the share menu doesn't offer Print.

Guests' phones need to be on the house Wi‑Fi to print. Android phones may not see the SELPHY: they can tap **Save image** and AirDrop or send it to someone with an iPhone, or bring the phone to the iPad.

## NFC tag / QR code

Write the hunt address (or the main address) to an NTAG213/215 sticker as a URL record, and put a QR code of the same address beside it.
