# SELPHY print box (ESP32)

Tap **Print** in the photo booth and the photo prints on the Canon SELPHY CP1500 at full 4×6 size, with no print screens on the iPad.

The web app opens a small page served by this board (a new tab flashes open for a moment), hands it the finished JPEGs, and the board sends them to the SELPHY over Wi-Fi with IPP, the protocol AirPrint uses. If the box can't be reached, the app falls back to the normal print options.

## What you need

- **An ESP32 board with PSRAM**, for example an ESP32-S3-DevKitC-1 **N8R8**. A classic Arduino (Uno, Nano) won't work: it has no Wi-Fi and only 2 KB of memory, and each print is about half a megabyte.
- A USB-C cable and a USB power plug to keep it running.
- The board, the SELPHY and the iPads on the **same 2.4 GHz Wi-Fi**. The SELPHY must be in its normal Wi-Fi mode, not its direct-connection mode.

## Set up the board (once)

1. Install the Arduino IDE. In **Boards Manager**, install **esp32 by Espressif Systems**.
2. Open `selphy_bridge/selphy_bridge.ino` and fill in `WIFI_SSID` and `WIFI_PASS` at the top.
3. **Tools** menu: Board **ESP32S3 Dev Module**, PSRAM **OPI PSRAM**, USB CDC On Boot **Enabled**.
4. Plug in the board and click **Upload**.
5. Open the **Serial Monitor** at 115200. It should show the board joining Wi-Fi, then find the SELPHY and list the formats and paper it accepts.
   - If it warns that `image/jpeg` isn't listed, the SELPHY won't take JPEGs from the box directly.
   - If it says the paper name isn't listed, copy the postcard name from the list into `MEDIA` and upload again.
   - If it can't find the SELPHY, set `PRINTER_IP_FIXED` to the printer's IP address (shown in the SELPHY's Wi-Fi settings).
6. Open **http://photobooth-printer.local** on any device on the Wi-Fi to see the status page.

## Turn it on in the app (once per iPad or phone)

Open the app once with the box's address added:

- `https://jontran7.github.io/photobooth/?printer=photobooth-printer.local`
- `https://jontran7.github.io/photobooth/hunt.html?printer=photobooth-printer.local`

That device remembers it. To turn it off again, open the app with `?printer=off`.
