import logging
import urllib3
import time
import sys
from datetime import datetime, timedelta, timezone
from elasticsearch import Elasticsearch, helpers
from dotenv import load_dotenv
import os
load_dotenv()
# ======================================================
# 1. LOCAL CONFIGURATION (ตั้งค่าตรงนี้)
# ======================================================

# 🔧 เลือก Database ที่จะเชื่อมต่อ
# ถ้า Elastic รันใน Docker เครื่องตัวเอง -> "https://elastic:pass@localhost:9200"
# ถ้า Elastic อยู่บน Server -> ตั้ง ELASTIC_SERVER ใน .env
ES_USER = os.getenv("ELASTIC_USERNAME")
ES_PASS = os.getenv("ELASTIC_PASSWORD")
ELASTIC_HOST_URL = os.getenv("ELASTIC_HOST")

if not ELASTIC_HOST_URL and ES_USER and ES_PASS:
    ES_SERVER = os.getenv("ELASTIC_SERVER", "localhost:9200")
    ELASTIC_HOST_URL = f"https://{ES_USER}:{ES_PASS}@{ES_SERVER}"

ELASTIC_HOST = [ELASTIC_HOST_URL] if ELASTIC_HOST_URL else []

# 🔧 ตั้งค่า Site ที่ต้องการดึง
SITE_CONFIGS = [
    { "name": "CBT", "index": "cybertron-o365*" },
    { "name": "RCL", "index": "rcl-o365*" },
    { "name": "OSOT", "index": "osotspa-o365*" },
    { "name": "EWS", "index": "ews-o365*"  },
    { "name": "BRB", "index": "boonrawd-o365*"  },
    { "name": "ACIS", "index": "acis-o365*"  },
]

TARGET_INDEX = "dsummary-by-user-o365"
DAYS_BACK = 400  # ดึงย้อนหลังกี่วัน (ครอบคลุมปี 2025-2026)

# ======================================================
# 2. SETUP & UTILS
# ======================================================
logging.basicConfig(level=logging.INFO, format='%(asctime)s [%(levelname)s] %(message)s')
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
logging.getLogger("elasticsearch").setLevel(logging.ERROR)

BKK_TZ = timezone(timedelta(hours=7))

# ลอง Import Library เสริม (ถ้าไม่มีก็ใช้ฟังก์ชันสำรอง)
try:
    from user_agents import parse
    HAS_USER_AGENTS = True
except ImportError:
    HAS_USER_AGENTS = False
    print("⚠️  Warning: 'user-agents' library not found. Installing it is recommended for better OS detection.")
    print("   Run: pip install user-agents")

def connect_elastic():
    print(f"🔌 Connecting to Elasticsearch at: {ELASTIC_HOST} ...")
    es = Elasticsearch(
        ELASTIC_HOST, 
        verify_certs=False,
        request_timeout=120
    )
    if not es.ping():
        print("❌  Connection Failed! Please check your VPN or IP address.")
        sys.exit(1)
    print("✅  Connected Successfully!")
    return es

es = connect_elastic()

def detect_os_smart(ua_string):
    """ใช้ user_agents lib ถ้ามี ถ้าไม่มีใช้แบบบ้านๆ"""
    if not ua_string: return "Unknown"
    
    if HAS_USER_AGENTS:
        try:
            parsed = parse(ua_string)
            os_fam = parsed.os.family
            if os_fam == "Mac OS X": os_fam = "macOS"
            if os_fam != "Other":
                return os_fam
        except:
            pass
            
    # Fallback Logic
    ua = ua_string
    if "Windows" in ua: return "Windows"
    if "Macintosh" in ua or "Mac OS" in ua: return "Mac"
    if "Android" in ua: return "Android"
    if "iPhone" in ua: return "iPhone"
    if "iPad" in ua: return "iPad"
    if "Linux" in ua: return "Linux"
    return "Other"

# ======================================================
# 3. CORE FUNCTIONS
# ======================================================
def get_logs_history(site_config, days_back):
    now = datetime.now(BKK_TZ)
    start_time = now - timedelta(days=days_back)
    
    index_pattern = site_config["index"]
    site_name = site_config["name"]
    
    print(f"\n🔍 [Scanning] Site: {site_name} | Since: {start_time.strftime('%Y-%m-%d')}")

    query = {
        "query": {
            "bool": {
                "filter": [
                    {
                        "range": {
                            "@timestamp": {
                                "gte": start_time.isoformat(),
                                "lte": now.isoformat()
                            }
                        }
                    },
                    {
                        "term": {
                            "dvchost": "azureactivedirectory"
                        }
                    },
                    {
                        "wildcard": {
                            "duser.keyword": "*@*"
                        }
                    }
                ]
            }
        },
        "_source": ["@timestamp", "duser", "useragent", "src_ip", "client_ip", "src", "action", "Operation"] 
    }

    try:
        scan_gen = helpers.scan(
            es,
            index=index_pattern,
            query=query,
            scroll='10m',
            size=5000
        )
        return scan_gen
    except Exception as e:
        print(f"❌ Error scanning {site_name}: {e}")
        return []

def update_user_summary(user, new_devices_list):
    existing_agents = []
    existing_id = None
    
    try:
        res = es.search(
            index=TARGET_INDEX, 
            body={"size": 1, "query": {"term": {"user.keyword": user}}}
        )
        if res['hits']['total']['value'] > 0:
            existing_id = res['hits']['hits'][0]['_id']
            existing_agents = res['hits']['hits'][0]['_source'].get("useragent", [])
    except Exception as e:
        logging.error(f"Search error: {e}")

    # Merge Logic
    device_map = {}
    
    # 1. Load Existing
    for item in existing_agents:
        key = item.get('agent', 'unknown')
        device_map[key] = item

    # 2. Merge New Data
    for new_dev in new_devices_list:
        key = new_dev['agent']
        
        if key in device_map:
            old_item = device_map[key]
            # Update only if newer timestamp found
            if new_dev['@tu'] > old_item.get('@tu', ''):
                old_item['@tu'] = new_dev['@tu']
                old_item['last_ip'] = new_dev['last_ip']
                old_item['site'] = new_dev['site']
            
            old_item['count'] = old_item.get('count', 0) + 1
        else:
            device_map[key] = new_dev

    final_list = list(device_map.values())

    doc_body = {
        "user": user,
        "useragent": final_list,
        "@timestamp_update": datetime.now(BKK_TZ).isoformat(),
        "device_count": len(final_list)
    }

    try:
        if existing_id:
            es.update(index=TARGET_INDEX, id=existing_id, doc=doc_body, refresh=False)
        else:
            doc_body["@timestamp"] = datetime.now(BKK_TZ).isoformat()
            es.index(index=TARGET_INDEX, document=doc_body, refresh=False)
    except Exception as e:
        logging.error(f"Save error {user}: {e}")

# ======================================================
# 4. MAIN PROCESS
# ======================================================
def process_history():
    users_batch = {}
    total_count = 0

    # 1. ดึงข้อมูล
    for site_config in SITE_CONFIGS:
        history_gen = get_logs_history(site_config, days_back=DAYS_BACK)
        
        for hit in history_gen:
            total_count += 1
            if total_count % 5000 == 0:
                sys.stdout.write(f"\r   ⏳ Processed {total_count} logs...")
                sys.stdout.flush()

            src = hit['_source']
            duser = src.get("duser")
            if not duser: continue

            ip_addr = src.get("client_ip") or src.get("src_ip") or src.get("src") or "N/A"
            ua_string = src.get("useragent", "Unknown")
            timestamp = src.get("@timestamp")
            
            device_data = {
                "site": site_config["name"],
                "agent": ua_string,
                "device": detect_os_smart(ua_string),
                "last_ip": ip_addr,
                "@tu": timestamp,
                "@tc": timestamp,
                "count": 1
            }

            if duser not in users_batch:
                users_batch[duser] = []
            
            users_batch[duser].append(device_data)

    print(f"\n\n✅ Aggregation Complete!")
    print(f"   Total Logs: {total_count}")
    print(f"   Total Users Found: {len(users_batch)}")
    print("------------------------------------------------")

    # 2. บันทึกข้อมูล
    print("💾 Saving to Database (This might take a moment)...")
    for i, (user, new_devices_list) in enumerate(users_batch.items()):
        update_user_summary(user, new_devices_list)
        if (i + 1) % 100 == 0:
             sys.stdout.write(f"\r   Saved {i + 1}/{len(users_batch)} users...")
             sys.stdout.flush()

    print(f"\n\n🎉 IMPORT COMPLETED SUCCESSFULLY!")

if __name__ == "__main__":
    print("="*40)
    print("   HISTORY IMPORT TOOL (LOCAL DEV MODE)")
    print("="*40)
    process_history()