import logging
import urllib3
from datetime import datetime, timedelta, timezone
from elasticsearch import Elasticsearch, helpers
from dotenv import load_dotenv
import os
import geoip2.database
load_dotenv()
# ======================================================
# 1. CONFIGURATION
# ======================================================
logging.basicConfig(
    level=logging.INFO, 
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
logging.getLogger("elasticsearch").setLevel(logging.ERROR)
ES_USER = os.getenv("ELASTIC_USERNAME")
ES_PASS = os.getenv("ELASTIC_PASSWORD")
ELASTIC_HOST_URL = os.getenv("ELASTIC_HOST")

if not ELASTIC_HOST_URL and ES_USER and ES_PASS:
    ES_SERVER = os.getenv("ELASTIC_SERVER", "localhost:9200")
    ELASTIC_HOST_URL = f"https://{ES_USER}:{ES_PASS}@{ES_SERVER}"

# Fallback for empty host handling if needed, though clean ELASTIC_HOST_URL is expected
if not ELASTIC_HOST_URL:
    logging.warning("ELASTIC_HOST or credentials not fully set.")

BKK_TZ = timezone(timedelta(hours=7))


import json

MANAGED_SITES_FILE = os.path.join(os.path.dirname(__file__), "backend", "data", "managed_sites.json")

def load_site_configs():
    """Load site configs from managed_sites.json (managed via frontend).
    Falls back to hardcoded defaults if file is missing or empty."""
    try:
        if os.path.exists(MANAGED_SITES_FILE):
            with open(MANAGED_SITES_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                sites = data.get("sites", [])
                # Filter only sites that have both name and index
                valid = [s for s in sites if s.get("name") and s.get("index")]
                if valid:
                    logging.info(f"✅ Loaded {len(valid)} site configs from {MANAGED_SITES_FILE}")
                    return valid
    except Exception as e:
        logging.warning(f"⚠️ Could not load managed sites: {e}")
    
    # Fallback to hardcoded defaults
    logging.info("ℹ️ Using default hardcoded SITE_CONFIGS")
    return [
        {"name": "CBT", "index": "cybertron-o365*"},
        {"name": "RCL", "index": "rcl-o365*"},
        {"name": "OSOT", "index": "osotspa-o365*"},
        {"name": "EWS", "index": "ews-o365*"},
        {"name": "BRB", "index": "boonrawd-o365*"},
        {"name": "ACIS", "index": "acis-o365*"},
        {"name": "OIC", "index": "oic-o365*"},
    ]

SITE_CONFIGS = load_site_configs()
TARGET_INDEX = "dsummary-by-user-o365"


# ======================================================
# 2. ELASTICSEARCH CONNECTION
# ======================================================
es = Elasticsearch(
    ELASTIC_HOST_URL, 
    verify_certs=False,
    request_timeout=60
)

# ======================================================
# 2.1 GEOIP DATABASE
# ======================================================
geoip_reader = None
try:
    # Adjust path if necessary based on where you run the script
    DB_PATH = os.path.join("backend", "app", "data", "GeoLite2-City.mmdb")
    if os.path.exists(DB_PATH):
        geoip_reader = geoip2.database.Reader(DB_PATH)
        logging.info(f"✅ Loaded GeoIP database from {DB_PATH}")
    else:
        logging.warning(f"⚠️ GeoIP database not found at {DB_PATH}. Run update_geoip.py first.")
except Exception as e:
    logging.error(f"❌ Failed to load GeoIP database: {e}")

# ======================================================
# 3. HELPER FUNCTIONS
# ======================================================
def get_logs_from_site(site_config, hours=2):
    """
    ดึงข้อมูลจาก Index ที่กำหนด (รองรับ Multi-Site)
    """
    now = datetime.now(BKK_TZ)
    start_time = now - timedelta(hours=hours)
    
    index_pattern = site_config["index"]
    site_name = site_config["name"]
    
    logging.info(f"📍 Scanning Site: [{site_name}] Index: [{index_pattern}]...")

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
            scroll='5m',
            size=2000
        )
        return list(scan_gen)
    except Exception as e:
        logging.error(f"⚠️ Error scanning site {site_name}: {e}")
        return []

def detect_os(useragent: str) -> str:
    if not useragent: return "Unknown"
    ua = useragent
    if "Windows" in ua: return "Windows"
    if "Macintosh" in ua or "Mac OS" in ua: return "Mac"
    if "Android" in ua: return "Android"
    if "iPhone" in ua: return "iPhone"
    if "iPad" in ua: return "iPad"
    if "Linux" in ua: return "Linux"
    if "BAV2ROPC" in ua: return "MFA Client"
    if "python" in ua.lower(): return "Python Script"
    return "Other"

# ======================================================
# 4. CORE LOGIC (Process & Update)
# ======================================================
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
        logging.error(f"Error searching user {user}: {e}")

    # Merge Logic
    device_map = {}
    for item in existing_agents:
        # ใช้ Key ผสม agent+site เพื่อแยก Device เดียวกันแต่คนละ Site
        # (หรือจะใช้ agent อย่างเดียวถ้ารวมกันก็ได้)
        key = item['agent'] 
        device_map[key] = item

    for new_dev in new_devices_list:
        key = new_dev['agent']
        
        if key in device_map:
            old_item = device_map[key]
            # Update ถ้าข้อมูลใหม่กว่า
            if new_dev['@tu'] > old_item.get('@tu', ''):
                old_item['@tu'] = new_dev['@tu']
                old_item['last_ip'] = new_dev['last_ip']
                # อัปเดต Site ล่าสุดที่เจอ
                old_item['site'] = new_dev['site']
                old_item['geo_city'] = new_dev.get('geo_city', 'Unknown')
                old_item['geo_country'] = new_dev.get('geo_country', 'Unknown')
            
            old_item['count'] = old_item.get('count', 1) + 1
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
        logging.error(f"Error saving user {user}: {e}")

def process_and_update_data():
    # In-Memory Batch สำหรับรวมข้อมูลทุก Site ก่อนบันทึก
    users_batch = {}
    
    total_logs_found = 0

    # 🔄 วนลูปดึงข้อมูลจากทุก Site ใน Config
    for site_config in SITE_CONFIGS:
        site_logs = get_logs_from_site(site_config, hours=2)
        total_logs_found += len(site_logs)
        
        if not site_logs:
            continue

        for hit in site_logs:
            src = hit['_source']
            duser = src.get("duser")
            if not duser: continue

            ip_addr = src.get("client_ip") or src.get("src_ip") or src.get("src") or "N/A"
            ua_string = src.get("useragent", "Unknown")
            timestamp = src.get("@timestamp")
            
            device_data = {
                "site": site_config["name"],  # <--- ระบุ Site ที่เจอ
                "agent": ua_string,
                "device": detect_os(ua_string),
                "last_ip": ip_addr,
                "@tu": timestamp,
                "@tc": timestamp,
                "count": 1
            }

            if duser not in users_batch:
                users_batch[duser] = []
            
            if duser not in users_batch:
                users_batch[duser] = []
            
            # --- GeoIP Enrichment ---
            geo_city = "Unknown"
            geo_country = "Unknown"
            
            # Use the global reader if available
            if geoip_reader:
                try:
                    if ip_addr and ip_addr != "N/A":
                        response = geoip_reader.city(ip_addr)
                        if response.city.name:
                            geo_city = response.city.name
                        if response.country.name:
                            geo_country = response.country.name
                except Exception:
                    # IP not found or invalid
                    pass
            
            device_data["geo_city"] = geo_city
            device_data["geo_country"] = geo_country
            # ------------------------

            users_batch[duser].append(device_data)

    logging.info(f"✅ Total: Aggregated {total_logs_found} logs from {len(SITE_CONFIGS)} sites into {len(users_batch)} users.")

    # บันทึกลง ES
    for user, new_devices_list in users_batch.items():
        update_user_summary(user, new_devices_list)

# ======================================================
# 5. ENTRY POINT
# ======================================================
if __name__ == "__main__":
    logging.info("--- Starting Multi-Site Summary Job ---")
    process_and_update_data()
    logging.info("--- Job Completed ---")