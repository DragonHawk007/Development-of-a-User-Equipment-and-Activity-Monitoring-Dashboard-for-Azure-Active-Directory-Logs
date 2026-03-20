# 🛠️ Developer Guide — Cybertron Monitor (Log Dashboard)

> คู่มือสำหรับนักพัฒนาที่ต้องการนำโปรเจกต์นี้ไปพัฒนาต่อ

---

## สารบัญ

1. [สถาปัตยกรรมระบบ](#1-สถาปัตยกรรมระบบ)
2. [โครงสร้างโปรเจกต์](#2-โครงสร้างโปรเจกต์)
3. [การตั้งค่า Environment](#3-การตั้งค่า-environment)
4. [การรันโปรเจกต์](#4-การรันโปรเจกต์)
5. [Backend — รายละเอียดเชิงลึก](#5-backend--รายละเอียดเชิงลึก)
6. [Frontend — รายละเอียดเชิงลึก](#6-frontend--รายละเอียดเชิงลึก)
7. [Elasticsearch — โครงสร้างข้อมูล](#7-elasticsearch--โครงสร้างข้อมูล)
8. [ระบบ WhiteIntel](#8-ระบบ-whiteintel)
9. [API Reference](#9-api-reference)
10. [แนวทางการพัฒนาต่อ](#10-แนวทางการพัฒนาต่อ)

---

## 1. สถาปัตยกรรมระบบ

```
┌──────────────┐     HTTP (Port 3000)     ┌──────────────────┐
│   Browser    │ ◄──────────────────────► │   Frontend       │
│   (User)     │                          │   Next.js 16     │
└──────────────┘                          │   React 19       │
                                          │   TailwindCSS 4  │
                                          └────────┬─────────┘
                                                   │ fetch()
                                                   ▼ Port 8000
                                          ┌──────────────────┐
                                          │   Backend        │
                                          │   FastAPI         │
                                          │   Python          │
                                          └────────┬─────────┘
                                                   │
                              ┌─────────────────────┼─────────────────────┐
                              ▼                     ▼                     ▼
                    ┌──────────────┐      ┌──────────────┐      ┌──────────────┐
                    │ Elasticsearch│      │  WhiteIntel  │      │  GeoIP DB    │
                    │ Port 9200    │      │  (External)  │      │  (MaxMind)   │
                    └──────────────┘      └──────────────┘      └──────────────┘
```

### การสื่อสารระหว่าง Component

| จาก → ไป | วิธี | รายละเอียด |
|-----------|------|-----------|
| Frontend → Backend | HTTP REST | `http://{hostname}:8000/api/*` (Dynamic hostname) |
| Backend → Elasticsearch | HTTPS | ผ่าน `elasticsearch-py` SDK, Index: `dsummary*` |
| Backend → WhiteIntel | HTTPS | REST API + JWT Token, Round-robin หลายบัญชี |

---

## 2. โครงสร้างโปรเจกต์

```
log-dashboard/
├── .env                          # ⚙️ Environment Variables
├── docker-compose.yml            # 🐳 Docker Compose Config
│
├── backend/                      # === Python FastAPI Backend ===
│   ├── Dockerfile                # Base: Playwright Python image
│   ├── requirements.txt          # Python dependencies
│   ├── seed_elastic.py           # Script: Import ข้อมูลเข้า Elasticsearch
│   ├── whiteintel_accounts.json  # 🔑 บัญชี WhiteIntel (สำหรับ Token Rotation)
│   ├── whiteintel_token.json     # 🔑 JWT Token ปัจจุบัน (Auto-generated)
│   ├── data/                     # ข้อมูล JSON สำหรับ Seed
│   └── app/
│       ├── main.py               # ⭐ API Endpoints + Risk Analysis Logic
│       └── utils.py              # ⭐ WhiteIntel Functions
│
├── frontend/                     # === Next.js Frontend ===
│   ├── Dockerfile                # Base: Node 20 Alpine
│   ├── package.json              # Node dependencies
│   └── app/
│       ├── layout.tsx            # Root Layout (Geist Font)
│       ├── page.tsx              # 📄 หน้า Dashboard (หน้าหลัก)
│       ├── globals.css           # Global CSS
│       ├── lib/
│       │   └── api.ts            # Helper: Dynamic API Base URL
│       ├── components/
│       │   └── WorldRegionMap.tsx # Component: แผนที่ Login Regions
│       ├── suspicious/
│       │   └── page.tsx          # 📄 หน้า Suspicious Activity
│       └── user/
│           └── [id]/
│               └── page.tsx      # 📄 หน้า User Profile (Dynamic Route)
│
├── back_qurry.py                 # Script: ดึงข้อมูลจาก Elasticsearch
├── backfill_geoip.py             # Script: เพิ่ม GeoIP ย้อนหลัง
├── get_device_o365.py            # Script: ดึง Device จาก O365
└── update_geoip.py               # Script: อัปเดท GeoIP
```

---

## 3. การตั้งค่า Environment

### 3.1 ไฟล์ `.env`

สร้างไฟล์ `.env` ที่ root ของโปรเจกต์:

```env
ELASTIC_USERNAME=userapio365
ELASTIC_PASSWORD=<your_password>
ELASTIC_HOST=https://<username>:<password>@<elasticsearch_ip>:9200
```

### 3.2 ไฟล์ `whiteintel_accounts.json`

อยู่ที่ `backend/whiteintel_accounts.json` — เก็บบัญชี WhiteIntel สำหรับ Token Rotation:

```json
[
    {
        "email": "account1@gmail.com",
        "password": "password1"
    },
    {
        "email": "account2@gmail.com",
        "password": "password2"
    }
]
```

> ⚠️ **ห้าม Commit ไฟล์นี้ขึ้น Public Repository** — ควรเพิ่มใน `.gitignore`

### 3.3 ไฟล์ `whiteintel_token.json`

ไฟล์นี้ **Auto-generated** โดยระบบ ไม่ต้องสร้างเอง:

```json
{
  "tokens": [
    { "email": "account1@gmail.com", "token": "eyJ..." },
    { "email": "account2@gmail.com", "token": "eyJ..." }
  ],
  "current_index": 0
}
```

---

## 4. การรันโปรเจกต์

### 4.1 รันด้วย Docker Compose (แนะนำ)

```bash
# Build และรันทั้ง Frontend + Backend
docker-compose up -d --build

# ดู Logs
docker-compose logs -f

# หยุดระบบ
docker-compose down
```

| Service | Container Name | Port |
|---------|---------------|------|
| Backend | `log-dashboard-backend` | `8000` |
| Frontend | `log-dashboard-frontend` | `3000` |

### 4.2 รันแบบ Manual (สำหรับ Development)

**Backend:**
```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

**Frontend:**
```bash
cd frontend
npm install
npm run dev
```

---

## 5. Backend — รายละเอียดเชิงลึก

### 5.1 Tech Stack

| Library | Version | หน้าที่ |
|---------|---------|---------|
| FastAPI | latest | Web Framework |
| Uvicorn | latest | ASGI Server |
| elasticsearch | 8.19.2 | Elasticsearch Client |
| user-agents | latest | Parse User-Agent String |
| python-dotenv | latest | อ่าน `.env` |
| requests | latest | HTTP Client (Sync) |
| httpx | latest | HTTP Client (Async) |
| geoip2 | latest | GeoIP Lookup |
| beautifulsoup4 | latest | HTML Parser |

### 5.2 ไฟล์หลัก: `app/main.py`

#### ฟังก์ชันสำคัญ

| ฟังก์ชัน | บรรทัด | หน้าที่ |
|---------|--------|---------|
| `analyze_risk_and_status()` | L53-346 | ⭐ วิเคราะห์ความเสี่ยง — เป็นหัวใจของระบบ |
| `load_summary_from_elastic()` | L357-366 | ดึงข้อมูลทั้งหมดจาก Elasticsearch |
| `refresh_global_stats()` | L388-482 | คำนวณสถิติรวม (รันตอน Startup + Background) |
| `whiteintel_token_refresh_loop()` | L488-497 | Background Task: Refresh Token ทุก 30 นาที |
| `lifespan()` | L499-512 | App Startup/Shutdown Handler |

#### API Endpoints

| Method | Endpoint | ฟังก์ชัน | หน้าที่ |
|--------|----------|---------|---------|
| `GET` | `/` | `read_root()` | Health Check |
| `GET` | `/api/logs` | `get_logs()` | ดึงรายการ User พร้อม Pagination/Filter/Sort |
| `GET` | `/api/user/{user_id}` | `get_user_details()` | ดึง Device ทั้งหมดของ User |
| `POST` | `/api/O365/check` | `get_check()` | ตรวจสอบ Anomaly + WhiteIntel |
| `POST` | `/api/logs/approve` | `approve_log()` | Approve Device |
| `POST` | `/api/logs/verify` | `verify_log()` | Verify/Mark Safe |
| `DELETE` | `/api/logs/delete` | `delete_log()` | ลบ Device Entry |
| `POST` | `/api/logs/approve_site` | `approve_site()` | Bulk Approve ทั้ง Site |
| `POST` | `/api/whiteintel/refresh-token` | `force_refresh_whiteintel_token()` | Refresh WI Token |

#### ฟังก์ชัน `analyze_risk_and_status()` — ลำดับการตรวจสอบ

```
1. CRITICAL RULES (ตรวจทุก Device ที่ยังไม่ verified)
   ├── 1a. Suspicious Agent Patterns (BAV2ROPC, node-fetch, curl, etc.)
   ├── 1b. Injection Patterns (%{, <script>, union select, sqlmap)
   ├── 1c. Generic/Minimal User-Agent
   └── 1d. Old Chrome Version (< 100)

2. Multi-Country Login Detection
   └── Flag ถ้า Login จาก > 3 ประเทศ

3. Classification: New vs Known Device
   └── New = สร้างไม่ถึง 24 ชม.

4. Browser Version Downgrade
   └── Flag ถ้าใช้ Major Version ต่ำกว่า Max ที่เคยใช้ (ห่าง > 1)

5. Rapid Site Change (Impossible Travel)
   └── Flag ถ้า Login 2 Site ต่างกัน < 1 ชั่วโมง

6. Unusual OS / Browser Detection
   └── เทียบกับ Trusted Baseline (Approved + Old devices)
   └── OS ที่ Global Share > 20% จะไม่ Flag
```

**Return Values:**
```python
risk_map: dict      # { "user_agent_string": "เหตุผล" }
status_map: dict    # { "user_agent_string": "New Device" | "Known Device" }
severity_map: dict  # { "user_agent_string": "critical" | "warning" }
```

### 5.3 ไฟล์: `app/utils.py`

| ฟังก์ชัน | หน้าที่ |
|---------|---------|
| `google_search_whiteintel(email)` | สร้าง Google Search URL สำหรับค้นหาใน WhiteIntel |
| `refresh_whiteintel_token_api()` | (Async) Login ทุกบัญชีและ Refresh Token |
| `_refresh_tokens_sync()` | (Sync) เวอร์ชัน Sync ของ Token Refresh |
| `check_leak_whiteintel(email)` | ตรวจสอบ Email ใน WhiteIntel API + Round-robin + Auto-retry |
| `_update_token_index(token_file, idx)` | อัปเดท `current_index` สำหรับ Round-robin |

### 5.4 Global State

```python
GLOBAL_STATS = {
    "suspicious": int,           # จำนวน User ที่ Suspicious
    "suspicious_users": list,    # รายชื่อ Email ที่ Suspicious
    "os_distribution": dict,     # สัดส่วน OS { "Windows": 50, "iOS": 30, ... }
    "top_users": list,           # Top 5 User ที่มี Device มากสุด
    "sites": list,               # Site ทั้งหมดที่พบ
    "reasons": dict,             # สาเหตุความเสี่ยงแบบ Aggregate
    "site_reasons": dict,        # สาเหตุความเสี่ยงแยกตาม Site
    "last_updated": datetime     # เวลาที่ Refresh ล่าสุด
}
```

> `GLOBAL_STATS` จะ Refresh อัตโนมัติตอน Startup, และ Refresh ในหลายกรณี เช่น Approve, Verify, Filter Suspicious

---

## 6. Frontend — รายละเอียดเชิงลึก

### 6.1 Tech Stack

| Library | Version | หน้าที่ |
|---------|---------|---------|
| Next.js | 16.1.0 | React Framework |
| React | 19.2.3 | UI Library |
| TailwindCSS | 4 | CSS Framework |
| Recharts | 3.6.0 | กราฟ (Pie, Bar) |
| Lucide React | 0.562.0 | ไอคอน |
| date-fns | 4.1.0 | จัดการวันเวลา |
| TypeScript | 5 | Type Safety |

### 6.2 หน้าเว็บ (Pages)

| Path | ไฟล์ | คำอธิบาย |
|------|------|-----------|
| `/` | `app/page.tsx` | Dashboard หลัก — สรุปภาพรวม, กราฟ, ตาราง User |
| `/suspicious` | `app/suspicious/page.tsx` | รายการ Suspicious Activity + WI Check + Approve |
| `/user/[id]` | `app/user/[id]/page.tsx` | โปรไฟล์ User — Timeline, Device, Map |

### 6.3 Components สำคัญ

| Component | ไฟล์ | หน้าที่ |
|-----------|------|---------|
| `WorldRegionMap` | `components/WorldRegionMap.tsx` | SVG Map แสดง Login Region ของ User |
| `StatCard` | `page.tsx` (Inline) | การ์ดแสดงตัวเลขสรุป (Dashboard) |
| `AlertCard` | `suspicious/page.tsx` (Inline) | การ์ดแสดง Alert (Suspicious) |
| `WiCheckButton` | `suspicious/page.tsx` (Inline) | ปุ่ม WI Check + แสดงสถานะ |

### 6.4 API Base URL

ไฟล์ `app/lib/api.ts` กำหนด Base URL แบบ Dynamic:

```typescript
export function getApiBaseUrl(): string {
    if (typeof window !== "undefined") {
        return `http://${window.location.hostname}:8000`;
    }
    return "http://localhost:8000";
}
```

> ระบบจะใช้ hostname ของ Browser อัตโนมัติ ทำให้ไม่ต้อง hardcode IP

### 6.5 หลักการตั้งชื่อ CSS / Style

- ใช้ **TailwindCSS v4** ทั้งหมด (ไม่มี custom CSS classes มาก)
- Design System: Modern Glassmorphism + Rounded corners (`rounded-3xl`)
- สี: Based on Slate + Blue + Red + Emerald palette
- Font: Geist Sans (Google Fonts)

---

## 7. Elasticsearch — โครงสร้างข้อมูล

### 7.1 Index Pattern

```
dsummary*
```

### 7.2 Document Structure

แต่ละ Document = 1 User (เก็บ Device ทั้งหมดใน Array)

```json
{
  "user": "user@example.com",
  "@timestamp_update": "2026-02-26T10:00:00Z",
  "useragent": [
    {
      "agent": "Mozilla/5.0 (Windows NT 10.0; ...) Chrome/133.0.0.0",
      "@tc": "2026-01-15T08:00:00Z",
      "@tu": "2026-02-26T09:30:00Z",
      "last_ip": "203.150.x.x",
      "device": "Windows 10",
      "site": "SITE_A",
      "count": 145,
      "geo_city": "Bangkok",
      "geo_country": "Thailand",
      "approved": false,
      "verified": false
    }
  ]
}
```

### 7.3 ฟิลด์สำคัญใน `useragent[]`

| ฟิลด์ | ประเภท | คำอธิบาย |
|-------|--------|-----------|
| `agent` | string | Raw User-Agent String (ใช้เป็น Unique Key) |
| `@tc` | datetime | เวลาสร้าง (Created) |
| `@tu` | datetime | เวลาอัปเดทล่าสุด (Updated) |
| `last_ip` | string | IP Address ล่าสุด |
| `device` | string | ประเภท Device (Windows, macOS, etc.) |
| `site` | string | Site / Location ที่ใช้งาน |
| `count` | int | จำนวนครั้งที่ Login |
| `geo_city` | string | เมือง (จาก GeoIP) |
| `geo_country` | string | ประเทศ (จาก GeoIP) |
| `approved` | bool | ได้รับ Approve แล้วหรือยัง |
| `verified` | bool | ได้รับ Verify (Mark Safe) แล้วหรือยัง |

---

## 8. ระบบ WhiteIntel

### 8.1 การทำงาน

```
1. Backend มี Background Task รันทุก 30 นาที
   └── เรียก refresh_whiteintel_token_api()
       └── Login ทุกบัญชีใน whiteintel_accounts.json
       └── เก็บ JWT Token ใน whiteintel_token.json

2. เมื่อ Frontend กด WI Check
   └── POST /api/O365/check { user, site }
       └── Backend วิเคราะห์ Risk ก่อน
       └── ถ้า Anomaly → เรียก check_leak_whiteintel(email)
           └── ใช้ Token จาก whiteintel_token.json
           └── Round-robin เริ่มจาก current_index
           └── ถ้า Token หมด → Auto-refresh + Retry
```

### 8.2 Rate Limiting

- ระหว่าง Request: `1 วินาที` (ผ่าน `WHITEINTEL_RATE_LIMIT_SECONDS`)
- ระหว่าง Login: `2 วินาที` (ป้องกัน Rate Limit จาก WhiteIntel)
- WI Check All (Frontend): `1.5 วินาที` ระหว่างแต่ละ User

### 8.3 การเพิ่มบัญชี WhiteIntel

1. เพิ่ม JSON Object ใน `backend/whiteintel_accounts.json`
2. Restart Backend หรือเรียก `POST /api/whiteintel/refresh-token`
3. ระบบจะ Login และเก็บ Token อัตโนมัติ

---

## 9. API Reference

### `GET /api/logs`

ดึงรายการ User ทั้งหมดพร้อม Risk Analysis

**Query Parameters:**

| Parameter | Type | Default | คำอธิบาย |
|-----------|------|---------|-----------|
| `page` | int | 1 | หน้า |
| `size` | int | 10 | จำนวนต่อหน้า (max 1000) |
| `search` | string | null | ค้นหา User หรือ IP |
| `only_suspicious` | bool | false | แสดงเฉพาะคนที่ Suspicious |
| `sort_by` | string | "last_active" | เรียงตาม: `last_active`, `summary` (device count) |
| `order` | string | "desc" | ลำดับ: `asc`, `desc` |
| `site` | string | null | กรองตาม Site |
| `reason` | string | null | กรองตามสาเหตุ |

**Response:**

```json
{
  "data": [ /* UserSummary[] */ ],
  "total": 150,
  "page": 1,
  "size": 10,
  "total_pages": 15,
  "stats": {
    "active_users": 500,
    "total_devices": 1200,
    "suspicious": 25,
    "os_distribution": { "Windows": 400, "iOS": 300 },
    "top_users": [...],
    "sites": ["SITE_A", "SITE_B"],
    "reasons": { "BAV2ROPC": { "count": 10, "hasCritical": true } },
    "site_reasons": { "SITE_A": { ... } }
  }
}
```

---

### `GET /api/user/{user_id}`

ดึง Device ทั้งหมดของ User พร้อม Risk Analysis

**Response:**

```json
{
  "data": [
    {
      "@timestamp": "2026-02-26T09:00:00Z",
      "duser": "user@example.com",
      "browser": "Chrome 133.0",
      "os": "Windows 10",
      "src": "203.150.x.x",
      "site": "SITE_A",
      "is_mobile": false,
      "is_anomaly": true,
      "anomaly_reason": "Legacy OAuth Protocol (BAV2ROPC)",
      "anomaly_severity": "critical",
      "verified": false,
      "device_status": "Known Device",
      "geo_city": "Bangkok",
      "geo_country": "Thailand",
      "raw_data": {
        "count": 145,
        "doc_id": "abc123",
        "doc_index": "dsummary-2026",
        "agent_string": "Mozilla/5.0 ..."
      }
    }
  ]
}
```

---

### `POST /api/O365/check`

ตรวจสอบ Anomaly + WhiteIntel สำหรับ User/Site

**Body:** `{ "user": "user@example.com", "site": "SITE_A" }`

**Response (Anomaly Found):**

```json
{
  "found": true,
  "is_anomaly": true,
  "WI_found": true | false | "expired",
  "count": 2,
  "whiteintel": { "found": true, "message": "...", "data": [...] },
  "results": [ /* anomalous devices */ ]
}
```

---

### `POST /api/logs/approve`

**Body:** `{ "doc_id": "...", "doc_index": "...", "agent": "..." }`

### `POST /api/logs/verify`

**Body:** `{ "doc_id": "...", "doc_index": "...", "agent": "..." }`

### `DELETE /api/logs/delete`

**Body:** `{ "doc_id": "...", "doc_index": "...", "agent": "...", "timestamp": "..." }`

### `POST /api/logs/approve_site`

**Body:** `{ "site": "SITE_A" }`

### `POST /api/whiteintel/refresh-token`

ไม่ต้องส่ง Body — Trigger Refresh ทันที

---

## 10. แนวทางการพัฒนาต่อ

### 10.1 เพิ่ม Risk Rule ใหม่

แก้ไขที่: `backend/app/main.py` → ฟังก์ชัน `analyze_risk_and_status()`

```python
# ตัวอย่าง: เพิ่ม Rule ตรวจจับ Login จาก TOR Exit Node
TOR_EXIT_IPS = set(["1.2.3.4", "5.6.7.8"])  # Load from file

for agent in agents:
    if agent.get("last_ip") in TOR_EXIT_IPS:
        risk_map[agent["agent"]] = "TOR Exit Node detected"
        severity_map[agent["agent"]] = "critical"
```

> **สำคัญ:** ต้อง return ค่าผ่าน `risk_map`, `status_map`, `severity_map`

### 10.2 เพิ่มหน้า Frontend ใหม่

1. สร้างโฟลเดอร์ใน `frontend/app/<page_name>/`
2. สร้างไฟล์ `page.tsx` (Next.js App Router Convention)
3. ใช้ `getApiBaseUrl()` จาก `app/lib/api.ts` เพื่อเรียก API

```tsx
"use client";
import { getApiBaseUrl } from "../lib/api";

export default function NewPage() {
    // fetch(`${getApiBaseUrl()}/api/new-endpoint`)
    return <div>New Page</div>;
}
```

### 10.3 เพิ่ม API Endpoint ใหม่

เพิ่มที่: `backend/app/main.py`

```python
@app.get("/api/new-endpoint")
def new_endpoint():
    return {"data": "..."}
```

### 10.4 การอัปเดท Elasticsearch Index

- Index Pattern อยู่ที่ตัวแปร `INDEX_SUMMARY = "dsummary*"`
- ถ้าต้องการเปลี่ยนชื่อ Index → แก้ตัวแปรนี้
- ใช้ `seed_elastic.py` เพื่อ Import ข้อมูลตั้งต้น

### 10.5 สิ่งที่ควรทำเพิ่ม (Improvement Ideas)

| หัวข้อ | รายละเอียด |
|--------|-----------|
| **Authentication** | เพิ่มระบบ Login (ยังไม่มี Auth) |
| **WebSocket** | เปลี่ยนจาก Polling เป็น Real-time |
| **Notification** | Push Alert เมื่อเจอ Critical ไปที่ Line/Telegram/Email |
| **Dashboard Customization** | ให้ User ปรับแต่ง Widget/Layout |
| **Audit Log** | บันทึกว่าใครกด Approve/Verify เมื่อไหร่ |
| **Unit Tests** | เพิ่ม Test สำหรับ Risk Analysis Logic |
| **Role-Based Access** | แยก Permission Admin / Viewer |
| **Auto-Block** | ลบ Session อัตโนมัติเมื่อ WI Found + Critical |

---

> **📝 Note:** หากมีคำถามเกี่ยวกับการพัฒนา สามารถดูโค้ดต้นฉบับได้ที่ไฟล์ `main.py` และ `utils.py` ซึ่งมี Comment อธิบายเป็นภาษาไทยอยู่ในโค้ด
