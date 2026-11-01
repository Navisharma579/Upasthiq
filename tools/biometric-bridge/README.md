# Upasthiq Biometric Integration (Face & Fingerprint)

यह टूल आपके ऑफिस में लगी किसी भी **Face Recognition & Fingerprint Biometric Machine** (जैसे eSSL, ZKTeco, Hikvision, Realtime, Matrix आदि) को **Upasthiq Attendance System** के साथ ऑटोमैटिक कनेक्ट करता है।

---

## 🌟 फीचर्स (Features)

1. **Face & Fingerprint Dual Support**:
   - चाहे कर्मचारी अपना चेहरा (Face) दिखाए या उंगली (Fingerprint) लगाए, सिस्टम दोनों को पहचानकर अटेंडेंस दर्ज करता है।
2. **Auto Punch-In & Punch-Out**:
   - पहली बार स्कैन करने पर **Punch-In** होगा।
   - दिन के अंत में स्कैन करने पर अपने आप **Punch-Out** हो जाएगा।
   - काम के घंटे (Elapsed Work Hours), रोस्टर और डेली अटेंडेंस तुरंत अपडेट हो जाते हैं।
3. **Anti-Bounce Protection**:
   - अगर कोई कर्मचारी 45 सेकंड के अंदर गलती से 2-3 बार लगातार चेहरा या फिंगरप्रिंट स्कैन कर दे, तो सिस्टम केवल पहला पंच रिकॉर्ड करेगा और बाकी डुप्लीकेट को इग्नोर कर देगा।
4. **Cloudinary Photo Sync**:
   - अगर आपकी फेस मशीन पंच के समय कैप्चर की गई फोटो भेजती है, तो वह सीधे आपके Cloudinary अकाउंट पर सुरक्षित स्टोर हो जाती है।
5. **Offline Queue Sync**:
   - अगर इंटरनेट बंद हो जाए, तो पंच ऑफलाइन फाइल में सुरक्षित रहते हैं और इंटरनेट आते ही बैच में सिंक हो जाते हैं।

---

## 🚀 मशीन कनेक्ट करने के 2 तरीके (2 Integration Methods)

### तरीका 1: Direct Cloud Push (ADMS / Web Server) - *बिना किसी PC के*
अगर आपकी मशीन में **ADMS / Cloud Server / Web Push** का ऑप्शन है:
1. मशीन के **Menu -> Comm. (Communication) -> Cloud Server / ADMS** में जाएं।
2. **Server Address / Domain**: अपने Upasthiq का सर्वर एड्रेस डालें (जैसे: `https://your-api.com` या Vercel URL)।
3. **Server Port**: `80` या `443`।
4. **Push URL / Webhook**: `/v1/attendance/biometric-punch`।
5. **Save** करें। अब जब भी कोई Face या Fingerprint लगाएगा, पंच सीधा Upasthiq में आ जाएगा!

---

### तरीका 2: Local LAN Bridge Agent (Office PC / Laptop)
अगर मशीन ऑफिस के लोकल Wi-Fi / LAN राउटर से जुड़ी है:
1. `tools/biometric-bridge/config.json` खोलें और अपनी मशीन का IP Address डालें:
   ```json
   {
     "upasthiqApiUrl": "http://localhost:3000/v1/attendance/biometric-punch",
     "device": {
       "ip": "192.168.1.201",
       "port": 4370
     }
   }
   ```
2. Windows पर **`start-bridge.bat`** पर डबल क्लिक करें और ऑप्शन `1` चुनें।
3. एजेंट मशीन से पंच रिसीव करके तुरंत Upasthiq API को भेज देगा।

---

## 🧪 अभी तुरंत टेस्ट कैसे करें (Simulator)

अगर मशीन अभी पास में नहीं है, तो आप तुरंत वर्चुअल फेस और फिंगरप्रिंट टेस्ट कर सकते हैं:

### 1-Click Run:
`start-bridge.bat` फाइल पर डबल क्लिक करें:
- **ऑप्शन 2**: Interactive Menu (कर्मचारी का कोड डालकर Face या Fingerprint टेस्ट करें)
- **ऑप्शन 3**: Automated Test (Face Punch-In, Anti-bounce, और Fingerprint Punch-Out का पूरा टेस्ट)

### Terminal / Command Prompt से:
```bash
# Automated demo test
node simulator.js --auto

# Single punch via Face
node simulator.js SA-001 FACE in

# Single punch via Fingerprint
node simulator.js SA-001 FINGERPRINT out
```

---

## 📋 Employee Code Matching Rule
मशीन में जब आप कर्मचारी को रजिस्टर करें (Enroll User):
- Upasthiq में Employee Code अगर `UP-001` है, तो मशीन में User ID `1` या `001` या `UP-001` रख सकते हैं।
- Upasthiq का स्मार्ट फ़ज़ी मैचर अपने आप `1`, `001` और `UP-001` को एक ही कर्मचारी से मैच कर लेता है।
