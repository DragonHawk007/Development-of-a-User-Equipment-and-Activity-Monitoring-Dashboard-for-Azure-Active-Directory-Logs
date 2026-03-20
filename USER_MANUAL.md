# 📖 คู่มือการใช้งาน Cybertron Monitor — Log Dashboard

> **Version:** 2.0 | **Last Updated:** 17 มีนาคม 2569

---

## สารบัญ

1. [ภาพรวมระบบ](#1-ภาพรวมระบบ)
2. [การเข้าใช้งาน](#2-การเข้าใช้งาน)
3. [หน้า Dashboard (หน้าหลัก)](#3-หน้า-dashboard-หน้าหลัก)
4. [หน้า Suspicious Activity](#4-หน้า-suspicious-activity)
5. [หน้า User Profile](#5-หน้า-user-profile)
6. [ระบบตรวจจับความเสี่ยง](#6-ระบบตรวจจับความเสี่ยง)
7. [การจัดการ Device](#7-การจัดการ-device)
8. [ระบบจัดการ Site](#8-ระบบจัดการ-site)
9. [ระบบ WhiteIntel](#9-ระบบ-whiteintel)
10. [คำถามที่พบบ่อย (FAQ)](#10-คำถามที่พบบ่อย-faq)

---

## 1. ภาพรวมระบบ

**Cybertron Monitor** คือระบบ Dashboard สำหรับเฝ้าระวังความปลอดภัยของบัญชีผู้ใช้ (User Account) ในองค์กร โดยมีความสามารถหลัก ดังนี้:

- **ตรวจสอบ Device** ที่ใช้งานของผู้ใช้แต่ละคน
- **วิเคราะห์ความเสี่ยง** อัตโนมัติ (Automated Risk Analysis)
- **ตรวจสอบข้อมูลรั่วไหล** ผ่าน WhiteIntel API
- **จัดการ Incident** ด้วย Approve / Verify / Delete
- **จัดการ Site** พร้อม Learning Period สำหรับ Site ใหม่
- **แสดงตำแหน่ง GeoIP** ของ IP Address บนแผนที่

### สถาปัตยกรรมระบบ

| Component | เทคโนโลยี | Port |
|-----------|-----------|------|
| Frontend | Next.js 15 (React 19) | `3000` |
| Backend | FastAPI (Python) | `8000` |
| Database | Elasticsearch | `9200` |
| GeoIP | MaxMind GeoLite2-City | — |
| Container | Docker Compose | — |

---

## 2. การเข้าใช้งาน

เปิดเว็บเบราว์เซอร์แล้วไปที่:

```
http://192.168.3.187:3000
```

ระบบจะแสดงหน้า Dashboard หลักทันที (ไม่ต้อง Login)

---

## 3. หน้า Dashboard (หน้าหลัก)

หน้านี้แสดงภาพรวมของระบบทั้งหมด

### 3.1 Summary Cards (การ์ดสรุป)

ด้านบนสุดจะแสดงการ์ด 4 ใบ:

| การ์ด | ความหมาย |
|--------|---------|
| **Total Users** | จำนวน User ทั้งหมดในระบบ |
| **Total Devices** | จำนวน Device ทั้งหมดที่เคย Login |
| **Suspicious Logs** | จำนวน User ที่มี Device ต้องสงสัย (คลิกเพื่อไปหน้า Suspicious) |
| **Page Devices** | จำนวน Device ที่แสดงในหน้าปัจจุบัน |

### 3.2 กราฟ

- **Device Distribution** (Pie Chart) — แสดงสัดส่วน OS ที่ผู้ใช้ใช้งาน เช่น Windows, macOS, iOS, Android
- **Top Users Activity** (Bar Chart) — แสดง 5 อันดับ User ที่มีจำนวน Device มากที่สุด

### 3.3 ตาราง User Status

แสดงรายชื่อ User พร้อมข้อมูลสรุป:

| คอลัมน์ | คำอธิบาย |
|---------|-----------|
| **Last Active** | วันเวลาที่ใช้งานล่าสุด |
| **Status** | สถานะ — `Clean` (ปกติ), `Suspicious` (ต้องสงสัย), `Critical` (วิกฤต) |
| **User** | อีเมลผู้ใช้ (คลิกเพื่อดูรายละเอียด) |
| **Devices** | จำนวน Device ที่ใช้งาน |
| **Platform** | ระบบปฏิบัติการหลัก |
| **Latest IP** | IP Address ล่าสุดที่ใช้งาน พร้อมตำแหน่ง GeoIP (ถ้ามี) |
| **Site Filter** | Site ที่ใช้งาน (มี Dropdown สำหรับกรองข้อมูลตาม Site) |
| **Location** | ตำแหน่งทางภูมิศาสตร์ (แสดงสูงสุด 2 ตำแหน่ง, ถ้ามีมากกว่าจะแสดง +N more) |
| **WI** | สถานะ WhiteIntel Check (สามารถกดตรวจสอบได้โดยตรงจากหน้า Dashboard) |

### 3.4 ฟีเจอร์ในหน้า Dashboard

- **🔍 ค้นหา** — พิมพ์ชื่อ User หรือ IP ในช่อง Search ด้านบนขวา (มี Debounce 500ms)
- **📊 เรียงลำดับ** — คลิกหัวคอลัมน์ "Devices" เพื่อเรียงตามจำนวน Device (สลับ Asc/Desc ได้)
- **🏢 กรอง Site** — ใช้ Dropdown "All Sites" ในหัวตาราง
- **📄 Pagination** — ใช้ปุ่ม Prev/Next ด้านล่างตาราง (แสดงหน้าละ 100 รายการ)
- **⚙️ จัดการ Site** — ปุ่ม "Sites" ด้านบนขวา สำหรับเพิ่ม/ลบ/กำหนด Learning Period ของ Site

---

## 4. หน้า Suspicious Activity

เข้าถึงได้โดย **คลิกที่การ์ด "Suspicious Logs"** ในหน้า Dashboard

### 4.1 Summary Cards

| การ์ด | ความหมาย |
|--------|---------|
| **Active Alerts** | จำนวน Alert ที่ยังไม่ได้จัดการ |
| **Affected Users** | จำนวน User ที่มีปัญหา |
| **Top Risk Factor** | สาเหตุความเสี่ยงที่พบบ่อยที่สุด (เปลี่ยนตาม Site ที่เลือก) |

### 4.2 ตัวกรอง (Filters)

| ตัวกรอง | การใช้งาน |
|---------|-----------|
| **All Sites** (Dropdown) | กรองแสดงเฉพาะ Site ที่เลือก |
| **All Risk Reasons** (Dropdown) | กรองตามประเภทความเสี่ยง เช่น BAV2ROPC, Unusual OS (แสดงจำนวนครั้งที่พบ และ ⚠ ถ้าเป็น Critical) |
| **Search** | ค้นหาตามชื่อ User หรือ IP (มี Debounce 500ms) |

### 4.3 ตาราง Incident Log

แต่ละแถวแสดงข้อมูล:

| คอลัมน์ | คำอธิบาย |
|---------|-----------|
| **Detected At** | เวลาที่ตรวจพบ |
| **Risk Reason** | สาเหตุที่ถูกแจ้งเตือน — Badge สีแดง = Critical, Badge สีส้ม = Warning |
| **User** | ชื่อผู้ใช้ (คลิกเพื่อดูรายละเอียด) |
| **IP Address** | IP ที่ใช้งาน |
| **Device / Browser** | OS และ Browser ที่ตรวจพบ |
| **Location (Site)** | Site ที่เกิดเหตุ |
| **Action** | ปุ่มจัดการ — WI Check, Approve |

### 4.4 ปุ่ม Action

| ปุ่ม | การทำงาน |
|------|-----------|
| **WI Check** | ตรวจสอบอีเมลว่ามีข้อมูลรั่วไหลใน WhiteIntel หรือไม่ |
| **Approve** | อนุมัติ Device ว่าเป็นของจริง (จะหายจากรายการ Suspicious) |
| **WI Check All** | ตรวจสอบ WhiteIntel ทุก User ในหน้า (ทำงานทีละรายการ หน่วงเวลา 1.5 วินาที/รายการ) — คลิกอีกครั้งเพื่อหยุดได้ |
| **Approve All in [Site]** | อนุมัติ Device ทั้งหมดใน Site ที่เลือก (แสดงเมื่อเลือก Site แล้ว, มี Confirm Dialog) |

### 4.5 สถานะ WI Check

| สถานะ | Badge | ความหมาย |
|--------|-------|---------|
| ยังไม่ตรวจ | `WI Check` (ปุ่มสีน้ำเงิน) | ยังไม่ได้ตรวจสอบ |
| กำลังตรวจ | `Checking...` (Loading) | กำลังเรียก API |
| ไม่พบข้อมูลรั่วไหล | `WI Safe` (สีเขียว) | ไม่พบข้อมูลในฐานข้อมูล WhiteIntel |
| พบข้อมูลรั่วไหล | `WI Found` (สีแดง) | ⚠️ พบข้อมูลรั่วไหล — ต้องดำเนินการทันที |
| Token หมดอายุ | `WI Expired` (สีเหลือง) | Token WhiteIntel หมดอายุ ระบบจะ Refresh อัตโนมัติ |
| Rate Limit | `WI Limit` (สีเหลือง) | ถึงขีดจำกัดการตรวจสอบรายวันแล้ว รอแล้วลองใหม่ |
| เกิดข้อผิดพลาด | `Retry` (สีเทา) | เกิดข้อผิดพลาด คลิกเพื่อลองใหม่ |

> **หมายเหตุ:** สถานะ WI Check ถูกบันทึกบน Server (Server-side Cache) ทำให้ข้อมูลถูก Share ข้าม Browser — ไม่ต้องตรวจซ้ำเมื่อเปิดจากเครื่องอื่น

---

## 5. หน้า User Profile

เข้าถึงโดย **คลิกที่ชื่อ User** จากตารางใดก็ได้

### 5.1 Profile Header

แสดงข้อมูลสรุปของ User:
- ชื่ออีเมล พร้อมอักษรตัวแรกเป็น Avatar
- สถานะโดยรวม — `Status Normal` (สีเขียว) หรือ `X Suspicious Events` (สีแดง พร้อม Animation กระพริบ)

### 5.2 ตัวกรอง

- **Platform Filter** — เลือกดูเฉพาะ Device ที่ต้องการ (เช่น Windows, iPhone, Android) แบบปุ่มกด
- **Time Range** — กรองตามช่วงวันที่ (มีปุ่ม X เพื่อ Clear)

### 5.3 กราฟ

- **Login Regions** — แผนที่โลก (SVG) แสดงตำแหน่งที่ Login โดยไฮไลท์ตามภูมิภาค — สามารถกดขยายเต็มจอ (Fullscreen) ได้
- **Device Distribution** — Pie Chart แสดงสัดส่วน OS ที่ใช้งาน

### 5.4 Detailed Activity Log (Timeline)

แสดงรายการ Device ทั้งหมดเป็นไทม์ไลน์ โดยแต่ละรายการแสดง:

- **OS / Platform** — ระบบปฏิบัติการ
- **Browser** — เบราว์เซอร์ที่ใช้
- **IP Address** — IP ที่ใช้งาน
- **Location** — เมือง, ประเทศ (ผ่าน GeoIP)
- **Timestamp** — วันเวลาที่ Activity เกิดขึ้น
- **Status Badge** — แสดงประเภทความเสี่ยง (ถ้ามี)
- **ปุ่มเรียงลำดับ** — สลับ Newest First / Oldest First ได้

### 5.5 การจัดการ Event

| ปุ่ม | อยู่ที่ | การทำงาน |
|------|---------|-----------|
| **Mark Safe** | ข้าง Event ที่เป็น Suspicious | ทำเครื่องหมายว่าตรวจสอบแล้ว Event นี้ปลอดภัย (Verified) |
| **Cleared** (Badge) | ข้าง Event ที่ Mark Safe แล้ว | แสดงว่า Event นี้ถูกตรวจสอบและยืนยันแล้ว |

#### ความหมายของสีจุด Timeline

| สี | ความหมาย |
|----|---------|
| 🔵 น้ำเงิน | Device ปกติ |
| 🟠 ส้ม | Suspicious (ต้องสอบสวน) |
| 🔴 แดง (กระพริบ) | Critical (ต้องดำเนินการด่วน) |
| 🟢 เขียว | Verified / ตรวจสอบแล้ว |

---

## 6. ระบบตรวจจับความเสี่ยง

ระบบวิเคราะห์ความเสี่ยงอัตโนมัติโดยแบ่งเป็น **2 ระดับ**:

### ระดับ Critical (วิกฤต — ต้องจัดการทันที)

| ประเภท | ตัวอย่าง / เกณฑ์ |
|--------|------------------|
| **Legacy OAuth Protocol** | ตรวจพบ BAV2ROPC ใน User-Agent — เป็นช่องทาง Credential Attack |
| **Automated Tools** | ตรวจพบ `node-fetch`, `python-requests`, `curl`, `go-http`, `okhttp` |
| **Injection Patterns** | ตรวจพบ `%{`, `<script>`, `union select`, `sqlmap` ใน User-Agent |
| **Generic User-Agent** | User-Agent เป็น `Mozilla/5.0` เฉยๆ — มักเป็นเครื่องมือโจมตี |

### ระดับ Warning (ต้องสอบสวน)

| ประเภท | คำอธิบาย |
|--------|-----------|
| **Multi-Country Login** | Login จากมากกว่า 3 ประเทศ — ประเทศที่ใช้น้อยจะถูก Flag |
| **Browser Downgrade** | ใช้ Browser เวอร์ชันเก่ากว่าที่เคยใช้ (Major version ต่างกัน > 1) บน OS เดียวกัน |
| **Rapid Site Change** | Login 2 Site ต่างกันภายในเวลาไม่ถึง 1 ชั่วโมง (Impossible Travel) |
| **Unusual OS** | ใช้ OS ที่ไม่เคยมีในประวัติของ User คนนี้ (ยกเว้น OS ที่มีสัดส่วน >20% ทั้งระบบ) |
| **Unusual Browser** | ใช้ Browser ที่ไม่เคยมีในประวัติของ User คนนี้ |

### การข้ามการตรวจจับ

- **Device ที่ Approved / Verified** — จะไม่ถูกวิเคราะห์ความเสี่ยงระดับ Warning
- **Critical Rules** จะตรวจจับเสมอ ยกเว้น Device ที่ถูก Verified แล้ว
- **Site ใน Learning Period** — จะข้ามการตรวจจับระดับ Warning ทั้งหมด (ดูหัวข้อ [8. ระบบจัดการ Site](#8-ระบบจัดการ-site))

---

## 7. การจัดการ Device

### 7.1 Approve (อนุมัติ)

- **ที่ไหน:** ปุ่ม `Approve` ในตาราง Suspicious Activity
- **ผลลัพธ์:** Device จะถูกทำเครื่องหมายเป็น `approved` และหายจากรายการ Suspicious
- **ใช้เมื่อ:** ตรวจสอบแล้วว่า Device เป็นของผู้ใช้จริง

### 7.2 Verify / Mark Safe (ยืนยันตรวจสอบแล้ว)

- **ที่ไหน:** ปุ่ม `Mark Safe` ในหน้า User Profile
- **ผลลัพธ์:** Event จะถูกทำเครื่องหมายเป็น `verified` (สีเขียว) แต่ข้อมูลยังอยู่ในระบบ
- **ใช้เมื่อ:** ตรวจสอบ Event ที่ต้องสงสัยแล้ว ต้องการบันทึกว่าได้ตรวจสอบแล้ว

### 7.3 Bulk Approve Site (อนุมัติทั้ง Site)

- **ที่ไหน:** ปุ่ม `Approve All in [Site]` ในหน้า Suspicious Activity (แสดงเมื่อเลือก Site)
- **ผลลัพธ์:** Device ทั้งหมดใน Site ที่เลือกจะถูก Approve (มี Confirm Dialog)
- **ใช้เมื่อ:** ต้องการ Approve Device จำนวนมากใน Site เดียวกัน

### ข้อแตกต่าง Approve vs Verify

| | Approve | Verify |
|--|---------|--------|
| ตำแหน่ง | หน้า Suspicious | หน้า User Profile |
| ผลที่ได้ | หายจากรายการ Suspicious | ยังอยู่แต่เปลี่ยนเป็นสีเขียว |
| ใช้กับ | Device ที่ยืนยันว่าเป็นของจริง | Event ที่ตรวจสอบแล้ว (อาจเป็นของจริงหรือจัดการแล้ว) |

---

## 8. ระบบจัดการ Site

### การเข้าถึง

กดปุ่ม **⚙️ Sites** ด้านบนขวาของหน้า Dashboard จะเปิด Modal สำหรับจัดการ Site

### 8.1 เพิ่ม Site ใหม่

กรอกข้อมูลแล้วกด **Add Site**:

| ฟิลด์ | คำอธิบาย |
|--------|-----------|
| **Name** | ชื่อ Site (จะถูกแปลงเป็นตัวพิมพ์ใหญ่อัตโนมัติ) |
| **Index** | Elasticsearch Index Pattern (เช่น `cybertron-o365*`) — ไม่จำเป็นต้องกรอก |
| **Learning Period** | จำนวนวันที่ให้ระบบ "เรียนรู้" — ค่า Default คือ 7 วัน |

### 8.2 Learning Period คืออะไร?

เมื่อเพิ่ม Site ใหม่ ระบบจะ **ข้ามการตรวจจับ Warning-level** ทั้งหมดสำหรับ Device ที่อยู่ใน Site นั้น ตลอดระยะเวลา Learning Period เพื่อ:

- ให้ระบบเก็บข้อมูลพฤติกรรมเบื้องต้น (Baseline)
- ลด False Positive ตอน Onboard Site ใหม่

สถานะจะแสดง Badge **🎓 Learning (Xd left)** ใน Modal จัดการ Site

> **หมายเหตุ:** Critical-level Rules (เช่น BAV2ROPC, Automated Tools) จะ **ไม่ถูกข้าม** แม้ในช่วง Learning Period

### 8.3 ลบ Site

กดไอคอน 🗑️ ข้าง Site ที่ต้องการลบ — จะลบเฉพาะการตั้งค่า ไม่ลบข้อมูล Log

---

## 9. ระบบ WhiteIntel

### WhiteIntel คืออะไร?

WhiteIntel เป็นบริการตรวจสอบข้อมูลรั่วไหล (Data Breach / Info Stealer) ระบบจะค้นหาว่าอีเมลของ User มีข้อมูลถูก Leak หรือไม่

### การใช้งาน WI Check

สามารถ WI Check ได้จาก **2 จุด**:

| จุดใช้งาน | วิธีใช้ |
|-----------|---------|
| **หน้า Dashboard** | คลิกปุ่ม `WI Check` ในคอลัมน์ WI ของตาราง User Status |
| **หน้า Suspicious Activity** | คลิกปุ่ม `WI Check` ในคอลัมน์ Action หรือกดปุ่ม `WI Check All` |

### Server-side Cache

ผลการตรวจสอบ WI จะถูก **บันทึกลง Server อัตโนมัติ** หมายความว่า:
- เปิดจาก Browser อื่น หรือเครื่องอื่น ก็เห็นผลลัพธ์เดียวกัน
- ไม่ต้องตรวจซ้ำ
- กดปุ่มสถานะเดิม (เช่น `WI Safe`, `WI Found`) จะตรวจสอบใหม่ได้

### การทำงานอัตโนมัติ

- **Token Refresh** — ระบบจะ Login ไปยัง WhiteIntel ทุก 30 นาที เพื่อต่ออายุ Token
- **Multi-Account Rotation** — ระบบหมุนเวียนใช้หลายบัญชี เพื่อลด Rate Limit
- **Auto-Retry** — ถ้า Token หมดอายุทั้งหมด ระบบจะ Refresh แล้วลองใหม่อัตโนมัติ

### การ Refresh Token แบบ Manual

หากต้อง Refresh Token ทันที สามารถเรียก API ได้โดยตรง:

```
POST http://192.168.3.187:8000/api/whiteintel/refresh-token
```

---

## 10. คำถามที่พบบ่อย (FAQ)

### Q: ทำไมบาง User ถูก Flag เป็น Suspicious ทั้งที่เป็น Device จริง?
**A:** ระบบวิเคราะห์ตาม Rule อัตโนมัติ หากตรวจสอบแล้วว่าเป็น Device จริง ให้กด **Approve** เพื่อลบออกจากรายการ Suspicious

### Q: WI Check แสดง "WI Expired" คืออะไร?
**A:** หมายถึง Token สำหรับเชื่อมต่อ WhiteIntel หมดอายุ ระบบจะ Refresh ทุก 30 นาทีอัตโนมัติ หรือรอสักครู่แล้วลองใหม่

### Q: WI Check แสดง "WI Limit" คืออะไร?
**A:** หมายถึงถึงขีดจำกัดการเรียก API ต่อวัน (Daily Rate Limit) แล้ว คลิกเพื่อลองใหม่ในภายหลัง หรือรอระบบหมุนเวียนไปใช้บัญชีถัดไป

### Q: "WI Found" หมายถึงอะไร? ต้องทำอย่างไร?
**A:** หมายถึงพบข้อมูลอีเมลในฐานข้อมูล Leak ของ WhiteIntel ต้อง:
1. แจ้ง User ให้เปลี่ยน Password ทันที
2. ตรวจสอบ Activity ล่าสุดของ User
3. พิจารณา Revoke Session หากจำเป็น

### Q: Approve กับ Verify ต่างกันอย่างไร?
**A:** ดูตารางเปรียบเทียบในหัวข้อ [7. การจัดการ Device](#7-การจัดการ-device)

### Q: Device ที่ Approve แล้วจะกลับมาเป็น Suspicious อีกไหม?
**A:** ไม่ — Device ที่ Approve แล้วจะไม่ถูกวิเคราะห์ความเสี่ยงระดับ Warning อีก แต่ยังตรวจจับ Critical Rules อยู่ (ยกเว้น Device ที่ Verified แล้ว)

### Q: "Rapid Site Change" คือ Attack หรือเปล่า?
**A:** ไม่จำเป็น อาจเป็น VPN หรือ Device ที่ใช้ต่อหลาย Site พร้อมกัน ควรตรวจสอบ IP และ Location ว่าสมเหตุสมผลหรือไม่

### Q: Learning Period ทำงานอย่างไร?
**A:** เมื่อเพิ่ม Site ใหม่พร้อม Learning Period ระบบจะไม่แจ้งเตือน Warning สำหรับ Device ใน Site นั้นจนกว่าจะเลยระยะเวลาที่กำหนด Critical Rules ยังทำงานปกติ

### Q: WI Check ในหน้า Dashboard กับหน้า Suspicious ต่างกันอย่างไร?
**A:** ไม่ต่างกัน — ทั้งคู่เรียก API เดียวกัน และผลลัพธ์ถูก Share ผ่าน Server Cache เดียวกัน

### Q: แผนที่ Login Regions ดูข้อมูลจากไหน?
**A:** ระบบใช้ GeoLite2-City Database เพื่อแปลง IP Address เป็นตำแหน่ง (เมือง, ประเทศ) ข้อมูลจะถูก Resolve อัตโนมัติจาก IP ของ Login แต่ละครั้ง

---
