import logging
import os
import geoip2.database
from elasticsearch import Elasticsearch, helpers
from dotenv import load_dotenv

load_dotenv()

# Setup Logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s [%(levelname)s] %(message)s')

# Config
ES_USER = os.getenv("ELASTIC_USERNAME")
ES_PASS = os.getenv("ELASTIC_PASSWORD")
ELASTIC_HOST_URL = os.getenv("ELASTIC_HOST")
if not ELASTIC_HOST_URL and ES_USER and ES_PASS:
    ES_SERVER = os.getenv("ELASTIC_SERVER", "localhost:9200")
    ELASTIC_HOST_URL = f"https://{ES_USER}:{ES_PASS}@{ES_SERVER}"

TARGET_INDEX = "dsummary-by-user-o365"

# Initialize ES
es = Elasticsearch(ELASTIC_HOST_URL, verify_certs=False, request_timeout=60)

# Initialize GeoIP
DB_PATH = os.path.join("backend", "app", "data", "GeoLite2-City.mmdb")
geoip_reader = None
try:
    if os.path.exists(DB_PATH):
        geoip_reader = geoip2.database.Reader(DB_PATH)
        logging.info(f"✅ Loaded GeoIP database from {DB_PATH}")
    else:
        logging.error(f"❌ GeoIP database not found at {DB_PATH}")
        exit(1)
except Exception as e:
    logging.error(f"❌ Failed to load GeoIP database: {e}")
    exit(1)

def get_location(ip):
    if not ip or ip in ["N/A", "Unknown", None]:
        return "Unknown", "Unknown"
    try:
        response = geoip_reader.city(ip)
        city = response.city.name or "Unknown"
        country = response.country.name or "Unknown"
        return city, country
    except Exception:
        return "Unknown", "Unknown"

def backfill_geo_data():
    logging.info(f"Starting backfill for index: {TARGET_INDEX}")
    
    query = {"query": {"match_all": {}}}
    
    # Use scan to iterate over all documents
    scan_gen = helpers.scan(es, index=TARGET_INDEX, query=query, scroll='5m')
    
    updates = []
    count = 0
    
    for hit in scan_gen:
        doc_id = hit['_id']
        source = hit['_source']
        user_agents = source.get('useragent', [])
        
        modified = False
        new_agents = []
        
        for agent in user_agents:
            # Check if Geo data is missing or Unknown
            city = agent.get('geo_city')
            country = agent.get('geo_country')
            ip = agent.get('last_ip')
            
            if not city or city == "Unknown" or not country or country == "Unknown":
                new_city, new_country = get_location(ip)
                if new_city != "Unknown" or new_country != "Unknown":
                    agent['geo_city'] = new_city
                    agent['geo_country'] = new_country
                    modified = True
            
            new_agents.append(agent)
        
        if modified:
            action = {
                "_op_type": "update",
                "_index": TARGET_INDEX,
                "_id": doc_id,
                "doc": {
                    "useragent": new_agents
                }
            }
            updates.append(action)
            count += 1
            
        if len(updates) >= 500:
            helpers.bulk(es, updates)
            logging.info(f"Updated {len(updates)} documents...")
            updates = []

    if updates:
        helpers.bulk(es, updates)
        logging.info(f"Updated remaining {len(updates)} documents.")

    logging.info(f"Backfill complete. Total documents updated: {count}")

if __name__ == "__main__":
    backfill_geo_data()
