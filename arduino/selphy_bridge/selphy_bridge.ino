// Phran Clan photo booth: SELPHY print bridge (ESP32-S3, Arduino IDE)
//
// Tap Print in the web app and the photo goes straight to the Canon SELPHY CP1500 at full 4x6 size,
// with no print screens on the iPad. The web app hands the finished JPEGs to this board over Wi-Fi;
// the board sends each one to the SELPHY with IPP (the protocol AirPrint uses underneath).
//
// Needs an ESP32 with PSRAM (each print is a ~0.5 MB JPEG), e.g. ESP32-S3-DevKitC-1 N8R8.
// A classic Arduino (Uno, Nano) can't do this: no Wi-Fi and only 2 KB of memory.
//
// Arduino IDE: Boards Manager → "esp32 by Espressif Systems". Tools → Board: "ESP32S3 Dev Module",
// PSRAM: "OPI PSRAM" (N8R8 boards), USB CDC On Boot: "Enabled". Serial Monitor at 115200.
//
// The board, the SELPHY and the iPads must be on the same 2.4 GHz Wi-Fi network
// (the SELPHY in its normal Wi-Fi mode, not its direct-connection mode).

#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <vector>

// ---------- Settings ----------
const char* WIFI_SSID = "YOUR-WIFI-NAME";
const char* WIFI_PASS = "YOUR-WIFI-PASSWORD";
const char* HOSTNAME = "photobooth-printer";            // the board answers at http://photobooth-printer.local
const char* APP_ORIGIN = "https://jontran7.github.io";   // only the photo booth app may send prints
const char* PRINTER_IP_FIXED = "";                      // empty: find the SELPHY by itself; or e.g. "192.168.1.50"
const char* MEDIA = "jpn_hagaki_100x148mm";             // SELPHY postcard paper, 100 x 148 mm

// ---------- State ----------
typedef std::vector<uint8_t> Bytes;
WebServer server(80);

IPAddress printerIP;
uint16_t printerPort = 631;
String printerPath = "/ipp/print";
String printerModel, formats, medias;
bool printerFound = false;

struct Job { uint8_t* data; size_t len; uint32_t firstTry; };
const int QMAX = 8;
Job jobs[QMAX];
int qHead = 0, qCount = 0;
uint32_t nextTry = 0;

uint8_t* upBuf = nullptr;
const size_t UP_CAP = 4 * 1024 * 1024;  // largest JPEG accepted
size_t upLen = 0;
bool upFail = false;

uint32_t requestId = 1;
uint32_t printedCount = 0;
String lastResult = "Waiting for prints";
bool sendJobOptions = true;  // turned off if the SELPHY rejects the paper/scaling options

// ---------- IPP messages ----------
void put8(Bytes& b, uint8_t v) { b.push_back(v); }
void put16(Bytes& b, uint16_t v) { b.push_back(v >> 8); b.push_back(v & 0xff); }
void put32(Bytes& b, uint32_t v) { put16(b, v >> 16); put16(b, v & 0xffff); }
void putStr(Bytes& b, const char* s) { size_t n = strlen(s); put16(b, n); b.insert(b.end(), s, s + n); }
void attr(Bytes& b, uint8_t tag, const char* name, const String& value) {
  put8(b, tag); putStr(b, name); putStr(b, value.c_str());
}
String printerUri() { return "ipp://" + printerIP.toString() + ":" + String(printerPort) + printerPath; }

// Version 2.0, the operation, and the attributes every request needs.
void ippStart(Bytes& b, uint16_t operation) {
  put16(b, 0x0200); put16(b, operation); put32(b, requestId++);
  put8(b, 0x01);  // operation attributes
  attr(b, 0x47, "attributes-charset", "utf-8");
  attr(b, 0x48, "attributes-natural-language", "en");
  attr(b, 0x45, "printer-uri", printerUri());
  attr(b, 0x42, "requesting-user-name", "photobooth");
}

void readN(WiFiClient& c, Bytes& out, long n) {
  uint32_t t = millis();
  while (n > 0 && millis() - t < 20000) {
    if (c.available()) { out.push_back(c.read()); n--; t = millis(); } else delay(1);
  }
}

// POSTs an IPP request (plus an optional document) to the SELPHY. Returns the HTTP status (or <0).
int ippPost(const Bytes& head, const uint8_t* doc, size_t docLen, Bytes& body) {
  WiFiClient c;
  c.setTimeout(20000);
  if (!c.connect(printerIP, printerPort)) return -1;
  c.printf("POST %s HTTP/1.1\r\nHost: %s:%u\r\nContent-Type: application/ipp\r\nContent-Length: %u\r\nConnection: close\r\n\r\n",
           printerPath.c_str(), printerIP.toString().c_str(), printerPort, (unsigned)(head.size() + docLen));
  c.write(head.data(), head.size());
  size_t off = 0;
  uint32_t t = millis();
  while (off < docLen) {
    size_t n = c.write(doc + off, min((size_t)4096, docLen - off));
    if (n == 0) { if (!c.connected() || millis() - t > 20000) return -2; delay(5); continue; }
    off += n; t = millis();
  }
  String status = c.readStringUntil('\n');
  int code = status.length() >= 12 ? status.substring(9, 12).toInt() : -3;
  bool chunked = false; long clen = -1;
  while (true) {
    String h = c.readStringUntil('\n'); h.trim();
    if (h.length() == 0) break;
    String l = h; l.toLowerCase();
    if (l.startsWith("transfer-encoding:") && l.indexOf("chunked") > 0) chunked = true;
    if (l.startsWith("content-length:")) clen = l.substring(15).toInt();
  }
  body.clear();
  if (chunked) {
    while (true) {
      String sz = c.readStringUntil('\n'); sz.trim();
      long n = strtol(sz.c_str(), nullptr, 16);
      if (n <= 0) break;
      readN(c, body, n);
      c.readStringUntil('\n');
    }
  } else if (clen >= 0) {
    readN(c, body, clen);
  } else {
    uint32_t t2 = millis();
    while ((c.connected() || c.available()) && millis() - t2 < 20000) { while (c.available()) body.push_back(c.read()); delay(1); }
  }
  c.stop();
  return code;
}

uint16_t ippStatus(const Bytes& r) { return r.size() >= 4 ? (r[2] << 8) | r[3] : 0xffff; }

// Asks the SELPHY what it accepts, so the Serial Monitor and the status page can show it.
void readPrinterInfo() {
  Bytes h; ippStart(h, 0x000B);  // Get-Printer-Attributes
  const char* want[] = { "document-format-supported", "media-supported", "printer-make-and-model" };
  for (int i = 0; i < 3; i++) { put8(h, 0x44); putStr(h, i == 0 ? "requested-attributes" : ""); putStr(h, want[i]); }
  put8(h, 0x03);
  Bytes r;
  int code = ippPost(h, nullptr, 0, r);
  if (code != 200 || r.size() < 8) { Serial.printf("Couldn't read the printer's details (HTTP %d)\n", code); return; }
  formats = ""; medias = ""; printerModel = "";
  String current;
  size_t p = 8;
  while (p < r.size()) {
    uint8_t tag = r[p++];
    if (tag == 0x03) break;
    if (tag < 0x10) continue;  // a group tag
    if (p + 2 > r.size()) break;
    uint16_t nl = (r[p] << 8) | r[p + 1]; p += 2;
    if (nl) { current = ""; for (int i = 0; i < nl && p + i < r.size(); i++) current += (char)r[p + i]; }
    p += nl;
    if (p + 2 > r.size()) break;
    uint16_t vl = (r[p] << 8) | r[p + 1]; p += 2;
    String v; for (int i = 0; i < vl && p + i < r.size(); i++) v += (char)r[p + i];
    p += vl;
    if (tag < 0x41 || tag > 0x49) continue;  // only text values
    if (current == "document-format-supported") formats += (formats.length() ? ", " : "") + v;
    else if (current == "media-supported") medias += (medias.length() ? ", " : "") + v;
    else if (current == "printer-make-and-model") printerModel = v;
  }
  Serial.println("Printer: " + printerModel);
  Serial.println("Formats: " + formats);
  Serial.println("Paper:   " + medias);
  if (formats.length() && formats.indexOf("image/jpeg") < 0)
    Serial.println("Warning: this printer doesn't list image/jpeg, so prints may be refused.");
  if (medias.length() && medias.indexOf(MEDIA) < 0)
    Serial.printf("Note: paper \"%s\" isn't listed. Set MEDIA to the postcard name from the list above.\n", MEDIA);
}

// Finds the SELPHY on the Wi-Fi with Bonjour (_ipp._tcp), unless a fixed IP is set.
bool findPrinter() {
  if (strlen(PRINTER_IP_FIXED)) {
    printerFound = printerIP.fromString(PRINTER_IP_FIXED);
    return printerFound;
  }
  int n = MDNS.queryService("ipp", "tcp");
  int pick = -1;
  for (int i = 0; i < n; i++) {
    String label = MDNS.txt(i, "ty") + " " + MDNS.hostname(i);
    Serial.printf("Found IPP printer: %s\n", label.c_str());
    if (label.indexOf("SELPHY") >= 0) { pick = i; break; }
  }
  if (pick < 0 && n == 1) pick = 0;
  if (pick < 0) { printerFound = false; return false; }
  IPAddress ip = MDNS.queryHost(MDNS.hostname(pick));
  if (ip == IPAddress()) { printerFound = false; return false; }
  printerIP = ip;
  printerPort = MDNS.port(pick);
  String rp = MDNS.txt(pick, "rp");
  printerPath = "/" + (rp.length() ? rp : String("ipp/print"));
  printerFound = true;
  return true;
}

// Sends one JPEG. Returns 0 when the SELPHY took it, 1 to try again shortly, 2 if it was refused.
int printJob(const Job& j) {
  Bytes h; ippStart(h, 0x0002);  // Print-Job
  attr(h, 0x42, "job-name", "phran-clan-print");
  attr(h, 0x49, "document-format", "image/jpeg");
  if (sendJobOptions) {
    put8(h, 0x02);  // job attributes
    attr(h, 0x44, "media", MEDIA);
    attr(h, 0x44, "print-scaling", "fill");
  }
  put8(h, 0x03);
  Bytes r;
  int code = ippPost(h, j.data, j.len, r);
  if (code != 200) { lastResult = "Can't reach the SELPHY (HTTP " + String(code) + "), retrying"; return 1; }
  uint16_t st = ippStatus(r);
  if (st < 0x0100) { printedCount++; lastResult = "Print " + String(printedCount) + " sent to the SELPHY"; return 0; }
  if (st == 0x0506 || st == 0x0507) { lastResult = "SELPHY busy, waiting"; return 1; }  // not accepting jobs / busy
  if (st == 0x040B && sendJobOptions) { sendJobOptions = false; lastResult = "Retrying without paper options"; return 1; }
  char hex[8]; snprintf(hex, sizeof hex, "0x%04X", st);
  lastResult = String("SELPHY refused the print (") + hex + ")";
  return 2;
}

// ---------- Web pages ----------
// The app opens this page in a new tab and passes it the finished JPEGs with postMessage. The page is
// served by this board over plain http, so it can send them on here even though the app itself is https.
const char SEND_PAGE[] PROGMEM = R"HTML(<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Sending to the SELPHY</title></head>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#f4f3ef;color:#121214;font:17px -apple-system,Helvetica,sans-serif">
<p id="s">Sending to the SELPHY…</p>
<script>
const APP = '%APP%', s = document.getElementById('s');
addEventListener('message', async (e) => {
  if (e.origin !== APP || !e.data || !e.data.blobs) return;
  const list = e.data.blobs; let ok = true;
  for (let i = 0; i < list.length; i++) {
    s.textContent = 'Sending print ' + (i + 1) + ' of ' + list.length + '…';
    const fd = new FormData(); fd.append('photo', list[i], 'print-' + (i + 1) + '.jpg');
    try { const r = await fetch('/print', { method: 'POST', body: fd }); if (!r.ok) ok = false; } catch (err) { ok = false; }
  }
  e.source.postMessage({ ok }, APP);
  s.textContent = ok ? 'Sent!' : 'Couldn’t send. Check the printer box.';
  setTimeout(() => window.close(), ok ? 200 : 3000);
});
if (window.opener) window.opener.postMessage({ ready: true }, APP);
else s.textContent = 'Open this from the photo booth app.';
</script></body></html>)HTML";

void handleSendPage() {
  String page(SEND_PAGE);
  page.replace("%APP%", APP_ORIGIN);
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "text/html", page);
}

void handleStatus() {
  String h = "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
             "<title>Photo booth printer</title><body style='font:16px -apple-system,sans-serif;margin:32px;background:#f4f3ef'>"
             "<h1 style='font-weight:300'>Photo booth printer</h1>";
  h += "<p>SELPHY: " + String(printerFound ? printerIP.toString() + " " + printerModel : "not found yet") + "</p>";
  h += "<p>Last: " + lastResult + "</p><p>Waiting to print: " + String(qCount) + " · Printed: " + String(printedCount) + "</p>";
  h += "<p style='color:#6a6a72;font-size:13px'>Formats: " + formats + "<br>Paper: " + medias + "</p>";
  server.send(200, "text/html", h);
}

void handleUpload() {
  HTTPUpload& u = server.upload();
  if (u.status == UPLOAD_FILE_START) {
    upLen = 0; upFail = false;
    if (!upBuf) upBuf = (uint8_t*)ps_malloc(UP_CAP);
    if (!upBuf) upFail = true;
  } else if (u.status == UPLOAD_FILE_WRITE && !upFail) {
    if (upLen + u.currentSize > UP_CAP) upFail = true;
    else { memcpy(upBuf + upLen, u.buf, u.currentSize); upLen += u.currentSize; }
  }
}

void handlePrint() {
  if (upFail || upLen == 0) { server.send(500, "text/plain", "upload failed"); return; }
  if (qCount >= QMAX) { server.send(503, "text/plain", "too many prints waiting"); return; }
  uint8_t* copy = (uint8_t*)ps_malloc(upLen);
  if (!copy) { server.send(500, "text/plain", "out of memory"); return; }
  memcpy(copy, upBuf, upLen);
  jobs[(qHead + qCount) % QMAX] = { copy, upLen, millis() };
  qCount++;
  Serial.printf("Queued a print (%u bytes), %d waiting\n", (unsigned)upLen, qCount);
  server.send(200, "text/plain", "queued");
}

// ---------- Setup and loop ----------
void setup() {
  Serial.begin(115200);
  delay(500);
  if (!psramFound()) Serial.println("No PSRAM found: pick a board with PSRAM and enable it under Tools → PSRAM.");
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(HOSTNAME);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Joining Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  Serial.println("\nBoard address: " + WiFi.localIP().toString());
  WiFi.setSleep(false);  // keeps it quick to answer
  MDNS.begin(HOSTNAME);
  MDNS.addService("http", "tcp", 80);
  Serial.printf("Status page: http://%s.local\n", HOSTNAME);

  if (findPrinter()) { Serial.println("SELPHY at " + printerUri()); readPrinterInfo(); }
  else Serial.println("No SELPHY found yet. Is it on and on this Wi-Fi? Will keep looking.");

  server.on("/", HTTP_GET, handleStatus);
  server.on("/send", HTTP_GET, handleSendPage);
  server.on("/print", HTTP_POST, handlePrint, handleUpload);
  server.begin();
}

void loop() {
  server.handleClient();

  static uint32_t lastLook = 0;
  if (!printerFound && millis() - lastLook > 10000) {
    lastLook = millis();
    if (findPrinter()) { Serial.println("SELPHY at " + printerUri()); readPrinterInfo(); }
  }

  if (qCount && printerFound && (int32_t)(millis() - nextTry) >= 0) {
    Job& j = jobs[qHead];
    int r = printJob(j);
    Serial.println(lastResult);
    bool giveUp = r == 2 || (r == 1 && millis() - j.firstTry > 5UL * 60 * 1000);  // 5 minutes
    if (r == 0 || giveUp) {
      free(j.data);
      qHead = (qHead + 1) % QMAX; qCount--;
      nextTry = millis() + (r == 0 ? 2000 : 0);  // a short gap so the SELPHY can start the print
    } else {
      nextTry = millis() + 3000;
    }
  }
}
