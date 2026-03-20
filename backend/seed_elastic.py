import json
import sys
import os
import traceback
from elasticsearch import Elasticsearch
from dotenv import load_dotenv
import urllib3

# โหลด Environment Variables จากไฟล์ .env ที่โฟลเดอร์นอกสุด
load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))

# ปิด Warning SSL
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

# --- ตั้งค่า Configuration ---
ES_HOST = os.getenv('ELASTIC_HOST')
ES_USER = os.getenv('ELASTIC_USERNAME')
ES_PASS = os.getenv('ELASTIC_PASSWORD')
ES_URL = ES_HOST or (f"https://{ES_USER}:{ES_PASS}@{os.getenv('ELASTIC_SERVER', 'localhost:9200')}" if ES_USER and ES_PASS else None)
if not ES_URL:
    print("❌ Error: ELASTIC_HOST or ELASTIC_USERNAME/PASSWORD not set in .env")
    sys.exit(1)
INDEX_NAME = "cybertron-o365*"

print("--- STARTING SEED SCRIPT ---")

try:
    print(f"1. Attempting to connect to {ES_URL}...")
    
    # สร้าง Connection แบบกำหนด Timeout (ถ้าค้างเกิน 5 วินาทีให้ตัด)
    es = Elasticsearch(
        [ES_URL],
        basic_auth=(ES_USER, ES_PASS),
        verify_certs=False,
        ssl_show_warn=False,
        request_timeout=5  # เพิ่ม timeout ไม่ให้เงียบ
    )
    
    # ลอง Ping
    # if not es.ping():
    #     print("❌ Error: Ping failed! (Server reachable but returned bad status)")
    #     print("   - Check Username/Password")
    #     print("   - Check if Server is ready")
    #     sys.exit(1)
        
    # # ดึง Version มาโชว์
    info = es.info()
    print(f"✅ Connected! Server Version: {info['version']['number']}")

    # อ่านไฟล์ JSON
    print("2. Reading logs.json...")
    try:
        with open("app/data/logs.json", "r", encoding="utf-8") as f:
            logs = json.load(f)
        print(f"   Found {len(logs)} logs.")
    except FileNotFoundError:
        print("❌ Error: File 'app/data/logs.json' not found.")
        print("   Make sure you are running this script inside 'backend' folder.")
        sys.exit(1)

    # เตรียม Index
    print(f"3. Preparing index '{INDEX_NAME}'...")
    if es.indices.exists(index=INDEX_NAME):
        print("   Deleting old index...")
        es.indices.delete(index=INDEX_NAME)

    # วนลูปยัดข้อมูล
    print("4. Inserting data...")
    count = 0
    for i, log in enumerate(logs):
        try:
            es.index(index=INDEX_NAME, document=log)
            count += 1
            if count % 10 == 0:
                print(f"   Inserted {count} logs...", end='\r') # print บรรทัดเดียว
        except Exception as e:
            print(f"\n❌ Failed to insert log #{i}: {e}")

    print(f"\n✅ SUCCESS! Total inserted: {count}")
    
    # ลอง Search ดูสัก 1 ทีเพื่อความชัวร์
    es.indices.refresh(index=INDEX_NAME)
    res = es.count(index=INDEX_NAME)
    print(f"   Verify Count in DB: {res['count']}")

except Exception:
    print("\n❌ CRITICAL ERROR:")
    traceback.print_exc()

print("--- END SCRIPT ---")