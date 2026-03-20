from fastapi import FastAPI, Body, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from elasticsearch import Elasticsearch, helpers
import os
import urllib3
from datetime import datetime, timedelta, timezone
from user_agents import parse
from typing import Dict, Any, List, Optional
from pydantic import BaseModel
from .utils import google_search_whiteintel, check_leak_whiteintel
import geoip2.database
import ipaddress

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
@app.middleware("http")
async def normalize_path_middleware(request, call_next):
    if "//" in request.url.path:
        new_path = request.url.path.replace("//", "/")
        request.scope["path"] = new_path
    response = await call_next(request)
    return response

from dotenv import load_dotenv
load_dotenv(os.path.join(os.path.dirname(__file__), "..", "..", ".env"))

ES_USER = os.getenv("ELASTIC_USERNAME")
ES_PASS = os.getenv("ELASTIC_PASSWORD")
ELASTIC_HOST = os.getenv("ELASTIC_HOST")

if not ELASTIC_HOST:
    # Fallback construction if full URL is not provided (optional safety net)
    if ES_USER and ES_PASS:
        ES_SERVER = os.getenv("ELASTIC_SERVER", "localhost:9200")
        ELASTIC_HOST = f"https://{ES_USER}:{ES_PASS}@{ES_SERVER}"
    else:
        print("Warning: ELASTIC_HOST not set in environment variables.")

INDEX_SUMMARY = "dsummary*" 

es = Elasticsearch(
    [ELASTIC_HOST],
    verify_certs=False,
    ssl_show_warn=False,
    request_timeout=60
)

# ==========================================
# GeoIP Initialization
# ==========================================
GEOIP_DB_PATH = os.path.join(os.path.dirname(__file__), "..", "data", "GeoLite2-City.mmdb")
geoip_reader = None
try:
    if os.path.exists(GEOIP_DB_PATH):
        geoip_reader = geoip2.database.Reader(GEOIP_DB_PATH)
        print(f"✅ Loaded GeoIP database from {GEOIP_DB_PATH}")
    else:
        print(f"⚠️ GeoIP database not found at {GEOIP_DB_PATH}")
except Exception as e:
    print(f"❌ Failed to load GeoIP database: {e}")

def get_location_from_ip(ip: str) -> tuple:
    """Resolve IP address to (city, country) using GeoLite2 database."""
    if not ip or ip in ["N/A", "Unknown", None, ""]:
        return "Unknown", "Unknown"
    # Skip private/reserved IPs
    try:
        ip_obj = ipaddress.ip_address(ip)
        if ip_obj.is_private or ip_obj.is_reserved or ip_obj.is_loopback:
            return "Private", "Private"
    except ValueError:
        return "Unknown", "Unknown"
    if not geoip_reader:
        return "Unknown", "Unknown"
    try:
        response = geoip_reader.city(ip)
        city = response.city.name or "Unknown"
        country = response.country.name or "Unknown"
        return city, country
    except Exception:
        return "Unknown", "Unknown"

def analyze_risk_and_status(agents, learning_sites=None):
    """
    วิเคราะห์ความเสี่ยงของ Device ทั้งหมดของ User 1 คน
    Return:
      - risk_map: { "user_agent_string": "Reason..." }
      - status_map: { "user_agent_string": "New Device" | "Known Device" }
    
    learning_sites: set of site names currently in learning period.
    Warning-level rules are skipped for agents from these sites.
    """
    if learning_sites is None:
        learning_sites = set()
    
    risk_map = {}
    status_map = {}
    severity_map = {}  # 'critical' = must delete, 'warning' = investigate
    
    # Helper: แปลง String เป็น Datetime
    def parse_time(t_str):
        if not t_str: return datetime.min.replace(tzinfo=timezone.utc)
        try:
            # รองรับทั้งแบบมี Timezone และไม่มี
            dt = datetime.fromisoformat(t_str.replace('Z', '+00:00'))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt
        except:
            return datetime.min.replace(tzinfo=timezone.utc)

    # =====================================================
    # 0. CRITICAL RULES — Always run, even for approved devices
    #    These detect attack patterns that should never be ignored
    # =====================================================
    
    SUSPICIOUS_AGENT_PATTERNS = {
        "BAV2ROPC": "Legacy OAuth Protocol (BAV2ROPC) - Credential Attack Vector",
        "node-fetch": "Automated tool detected: node-fetch",
        "python-requests": "Automated tool detected: python-requests",
        "curl/": "Automated tool detected: curl",
        "go-http": "Automated tool detected: go-http-client",
        "okhttp": "Automated tool detected: OkHttp",
    }
    INJECTION_PATTERNS = ["%{", "<script", "union select", "sqlmap"]
    MAX_COUNTRIES_BEFORE_ALERT = 3  # Alert if > 3 distinct countries

    # 0a. Suspicious/Automated Agent + Injection + Generic UA + Old Chrome
    for agent in agents:
        ua_str = agent.get("agent", "")
        
        # Skip if already verified by analyst
        if agent.get("verified"):
            continue
        
        # Check automation tools
        for pattern, reason in SUSPICIOUS_AGENT_PATTERNS.items():
            if pattern in ua_str:
                risk_map[ua_str] = reason
                severity_map[ua_str] = "critical"
                break
        
        # Check injection patterns
        if ua_str not in risk_map:
            for pat in INJECTION_PATTERNS:
                if pat in ua_str:
                    risk_map[ua_str] = f"Injection pattern detected in User-Agent: '{pat}'"
                    severity_map[ua_str] = "critical"
                    break
        
        # Check generic/minimal UA
        if ua_str not in risk_map and ua_str.strip() in ["Mozilla/5.0", "Mozilla/5.0 "]:
            risk_map[ua_str] = "Minimal/Generic User-Agent — common in attack tools"
            severity_map[ua_str] = "critical"

    # 0b. Multi-Country Login Detection
    countries = set()
    country_agents = {}
    for agent in agents:
        country = agent.get("geo_country", "Unknown")
        if agent.get("verified"):
            continue
        if country and country != "Unknown":
            countries.add(country)
            if country not in country_agents:
                country_agents[country] = []
            country_agents[country].append(agent)
    
    if len(countries) > MAX_COUNTRIES_BEFORE_ALERT:
        # Flag agents from less common countries
        country_counts = {c: len(a) for c, a in country_agents.items()}
        sorted_countries = sorted(country_counts.items(), key=lambda x: x[1])
        # Bottom half of countries by frequency are "unusual"
        unusual_countries = [c for c, _ in sorted_countries[:len(sorted_countries)//2]]
        
        for country in unusual_countries:
            for agent in country_agents[country]:
                ua_str = agent.get("agent", "")
                # Skip warning for sites in learning period
                if agent.get("site", "") in learning_sites:
                    continue
                if ua_str not in risk_map:
                    risk_map[ua_str] = f"Login from unusual country ({country}) — {len(countries)} countries detected"
                    severity_map[ua_str] = "warning"

    # 1. Classification: New vs Known Device
    # Logic: ถ้า @tc (เวลาสร้าง) เพิ่งเกิดขึ้นใน 24 ชม. ถือเป็น New Device
    now = datetime.now(timezone.utc)
    for agent in agents:
        # Skip if approved or verified
        if agent.get("approved") or agent.get("verified"): 
            continue

        tc = parse_time(agent.get("@tc"))
        ua_str = agent.get("agent", "")
        
        # ถ้าสร้างมาไม่ถึง 24 ชม.
        if (now - tc).total_seconds() < 86400: 
            status_map[ua_str] = "New Device"
        else:
            status_map[ua_str] = "Known Device"

    # 2. Risk: Browser Version Downgrade
    # Logic: ถ้ามีการใช้งาน Browser ตระกูลเดียวกัน แต่เวอร์ชันใหม่กว่า ดัน active "ก่อน" เวอร์ชันเก่า (หรือสลับไปมาผิดปกติ)
    # ในที่นี้เอา Simple Logic: ถ้า User ใช้ Version ต่ำกว่า Version สูงสุดที่ตัวเองเคยใช้ = น่าสงสัย
    
    # จัดกลุ่มตาม Browser Family
    browser_groups = {}
    for agent in agents:
        # Skip if approved or verified
        if agent.get("approved") or agent.get("verified"): 
            continue

        ua_str = agent.get("agent", "")
        parsed = parse(ua_str)
        family = parsed.browser.family
        version = parsed.browser.version # เป็น tuple (120, 0, 1) เปรียบเทียบได้เลย
        
        if family not in browser_groups: browser_groups[family] = []
        browser_groups[family].append({
            "agent": ua_str,
            "version": version,
            "version_str": parsed.browser.version_string,
            "os_family": parsed.os.family, # เก็บ OS Family ไว้เทียบด้วย
            "tu": parse_time(agent.get("@tu"))
        })
        
    for family, items in browser_groups.items():
        if len(items) < 2: continue
        
        # หาเวอร์ชันสูงสุดที่ User คนนี้เคยใช้ (แยกตาม OS จะดีกว่า แต่เบื้องต้นเทียบ Global ไปก่อนแล้ว filter ตอน detect)
        max_ver_item = max(items, key=lambda x: x['version'])
        
        # เช็คทุกตัวที่ Active ล่าสุด
        for item in items:
            # ต้องเป็น OS Family เดียวกันเท่านั้นถึงจะเทียบ version กัน
            # ป้องกัน false positive เช่น Chrome บน Android (v119) vs Chrome บน Windows (v120)
            if item['os_family'] != max_ver_item['os_family']:
                continue

            # ถ้าตัวนี้ Active ล่าสุด (ภายใน 12 ชม.) แต่ Version ต่ำกว่า Max Version ที่เคยใช้
            if (now - item['tu']).total_seconds() < 43200 and item['version'] < max_ver_item['version']:
                # Skip ถ้า Major Version ต่างกันแค่ 1 (เช่น Chrome 145 -> 144) เพราะเป็นเรื่องปกติจาก Auto-Update timing
                major_diff = max_ver_item['version'][0] - item['version'][0] if item['version'] and max_ver_item['version'] else 0
                if major_diff <= 1:
                    continue
                # Skip warning for sites in learning period
                browser_agent = next((a for a in agents if a.get('agent', '') == item['agent']), None)
                if browser_agent and browser_agent.get('site', '') in learning_sites:
                    continue
                risk_map[item['agent']] = f"Browser Downgrade detected ({family} {max_ver_item['version_str']} -> {item['version_str']} on {item['os_family']})"
                severity_map[item['agent']] = "warning"

    # 3. Risk: Rapid Site Change (Impossible Travel)
    # Logic: ถ้า User Active 2 Site ต่างกัน ในเวลาห่างกันไม่ถึง 1 ชั่วโมง
    # เรียงลำดับ Agent ตามเวลา Active ล่าสุด
    sorted_by_time = sorted([a for a in agents if not a.get("approved") and not a.get("verified")], key=lambda x: parse_time(x.get("@tu")), reverse=True)
    
    # เช็คเทียบตัวล่าสุด กับตัวรองๆ ลงไป
    if len(sorted_by_time) > 1:
        latest = sorted_by_time[0]
        latest_time = parse_time(latest.get("@tu"))
        latest_site = latest.get("site", "N/A")
        
        if latest_site != "N/A":
            for other in sorted_by_time[1:]:
                other_site = other.get("site", "N/A")
                other_time = parse_time(other.get("@tu"))
                
                # ถ้า Site ต่างกัน และเวลาห่างกันน้อยกว่า 1 ชม (3600 วิ)
                time_diff = abs((latest_time - other_time).total_seconds())
                if other_site != "N/A" and latest_site != other_site and time_diff < 3600:
                    # Skip warning if either site is in learning period
                    if latest_site in learning_sites or other_site in learning_sites:
                        continue
                    reason = f"Rapid Site Change: {other_site} to {latest_site} in {int(time_diff/60)} mins"
                    risk_map[latest['agent']] = reason
                    severity_map[latest['agent']] = "warning"
                    # Mark ตัวเก่าด้วยก็ได้ถ้าต้องการ
                    # risk_map[other['agent']] = reason 

    # 4. Risk: Unusual OS Detected
    # Logic Update: "Must Confirm Approve"
    # A device is considered "Unusual OS" if its OS family is NOT present in the "Trusted Baseline".
    # Trusted Baseline = (All Approved Devices) + (All Old Devices EXCLUDING Self)
    # This prevents a single unapproved device from validating itself just by being > 24h old.
    # [UPDATE] Global Baseline Check: If OS is globally common (>20% share), do NOT flag as unusual.

    from collections import Counter
    os_family_counts = Counter()
    browser_family_counts = Counter()
    
    # 1. Build Global Counts from potential baseline contributors (Approved OR Old)
    # We count ALL occurrences first, then subtract 'self' during validation.
    candidate_agents = []
    
    for agent in agents:
        # Check if "Trusted Source" (Approved or Old)
        is_approved = agent.get("approved", False)
        is_verified = agent.get("verified", False)
        
        tc = parse_time(agent.get("@tc"))
        is_old = (now - tc).total_seconds() >= 86400
        
        if is_approved or is_verified or is_old:
            ua_str = agent.get("agent", "")
            parsed = parse(ua_str)
            os_family = parsed.os.family
            browser_family = parsed.browser.family
            
            os_family_counts[os_family] += 1
            browser_family_counts[browser_family] += 1
            
            candidate_agents.append({
                "agent": ua_str,
                "os": os_family,
                "browser": browser_family,
                "is_approved": is_approved,
                "is_old": is_old
            })

    # 2. Validate All Unapproved Agents
    for agent in agents:
        if agent.get("approved") or agent.get("verified"): 
            continue

        ua_str = agent.get("agent", "")
        parsed = parse(ua_str)
        current_os = parsed.os.family
        current_browser = parsed.browser.family
        
        # Calculate Effective Baseline for this specific agent
        # Start with global counts
        eff_os_count = os_family_counts[current_os]
        eff_browser_count = browser_family_counts[current_browser]
        
        # If this agent ITSELF contributed to the count (because it is Old), subtract 1
        tc = parse_time(agent.get("@tc"))
        is_old = (now - tc).total_seconds() >= 86400
        
        if is_old:
            eff_os_count -= 1
            eff_browser_count -= 1
        
        # Now check if it exists in the REST of the baseline
        if eff_os_count <= 0:
            # [NEW] Check Global Baseline
            # If this OS is very common globally, forgive it (treat as Normal/New instead of Suspicious)
            is_globally_common = False
            try:
                # GLOBAL_STATS is defined in main module scope
                global_os_dist = GLOBAL_STATS.get("os_distribution", {})
                total_global_devices = sum(global_os_dist.values())
                this_os_global_count = global_os_dist.get(current_os, 0)
                
                if total_global_devices > 0:
                    share = this_os_global_count / total_global_devices
                    # If > 20% of all devices use this OS, don't flag as unusual
                    if share > 0.2: 
                        is_globally_common = True
            except Exception as e:
                # In case GLOBAL_STATS is not ready or accessible, fall back to strict mode
                pass

            if not is_globally_common:
                # Skip warning for sites in learning period
                agent_site = agent.get("site", "")
                if agent_site not in learning_sites:
                    risk_map[ua_str] = f"Unusual OS detected ({current_os})"
                    severity_map[ua_str] = "warning"
            
        elif eff_browser_count <= 0:
            # Only check browser if OS is known (to avoid double jeopardy, or check both?)
            # Let's check both as per original logic logic
            # Skip warning for sites in learning period
            agent_site = agent.get("site", "")
            if agent_site not in learning_sites:
                existing = risk_map.get(ua_str)
                reason = f"Unusual Browser detected ({current_browser})"
                if existing:
                    risk_map[ua_str] = f"{existing}, {reason}"
                    severity_map[ua_str] = "warning"
                else:
                    risk_map[ua_str] = reason
                    severity_map[ua_str] = "warning"

    return risk_map, status_map, severity_map

class ApproveLogRequest(BaseModel):
    doc_id: str
    doc_index: str
    agent: str


# ==========================================
# HELPER FUNCTIONS
# ==========================================
def load_summary_from_elastic():
    try:
        # ใช้ scan เพื่อดึงข้อมูลทั้งหมด
        query = {"query": {"match_all": {}}}
        scan_gen = helpers.scan(es, index=INDEX_SUMMARY, query=query, scroll='2m', size=1000)
        # Return _source, _id, and _index (to handle wildcards correctly during updates)
        return [{"_source": hit['_source'], "_id": hit['_id'], "_index": hit['_index']} for hit in scan_gen]
    except Exception as e:
        print(f"❌ Error scanning Elastic: {e}")
        return []

# ==========================================
# API ENDPOINTS
# ==========================================
@app.get("/")
def read_root():
    return {"status": "API Ready", "mode": "Backend Risk Analysis"}

from fastapi import FastAPI, Body, HTTPException, Query

# ... (rest of imports remains same, just ensuring Query is added)

GLOBAL_STATS = {
    "suspicious": 0,
    "last_updated": None,
    "suspicious_users": [],
    "os_distribution": {},
    "top_users": [],
    "sites": []
}

def refresh_global_stats():
    """
    Background Task: Scan all users to count total suspicious devices/users.
    This is resource intensive, so it should be run periodically or on startup.
    """
    print("Refreshing Global Stats...")
    try:
        # Scan all documents
        users_data = load_summary_from_elastic()
        total_suspicious = 0
        suspicious_list = []
        
        os_counts = {}
        user_device_counts = []
        unique_sites = set()
        reason_counts = {}
        site_reason_counts = {}
        
        for hit in users_data:
            user_doc = hit.get("_source", {})
            username = user_doc.get("user", "")
            agents = user_doc.get("useragent", [])
            
            # Analyze risk
            risk_map, _, severity_map = analyze_risk_and_status(agents, get_learning_sites())
            
            # Count if any agent is suspicious
            if any(a.get("agent", "") in risk_map for a in agents):
                total_suspicious += 1
                suspicious_list.append(username)
                
                # Count reasons globally and per-site
                for a in agents:
                    ua = a.get("agent", "")
                    if ua in risk_map:
                        r = risk_map[ua]
                        s = a.get("site", "N/A")
                        sev = severity_map.get(ua, "warning")
                        is_crit = (sev == "critical")
                        
                        if r not in reason_counts:
                            reason_counts[r] = {"count": 0, "hasCritical": is_crit}
                        reason_counts[r]["count"] += 1
                        if is_crit: reason_counts[r]["hasCritical"] = True
                        
                        if s and s != "N/A":
                            if s not in site_reason_counts:
                                site_reason_counts[s] = {}
                            if r not in site_reason_counts[s]:
                                site_reason_counts[s][r] = {"count": 0, "hasCritical": is_crit}
                            site_reason_counts[s][r]["count"] += 1
                            if is_crit: site_reason_counts[s][r]["hasCritical"] = True
            
            # --- Global Charts Logic ---
            # 1. OS Distribution
            for agent in agents:
                ua_str = agent.get("agent", "")
                try:
                    parsed = parse(ua_str)
                    os_family = parsed.os.family or "Unknown"
                    os_counts[os_family] = os_counts.get(os_family, 0) + 1
                except:
                    pass
                
                # 3. Collect Unique Sites
                site = agent.get("site", "N/A")
                if site and site != "N/A":
                    unique_sites.add(site)
            
            # 2. Top Users (by device count)
            device_count = len(agents)
            user_device_counts.append({
                "name": username.split('@')[0], # Display name
                "fullEmail": username,
                "value": device_count
            })
                
        # Sort and get Top 5 Users
        top_users = sorted(user_device_counts, key=lambda x: x["value"], reverse=True)[:5]

        GLOBAL_STATS["suspicious"] = total_suspicious
        GLOBAL_STATS["suspicious_users"] = suspicious_list
        GLOBAL_STATS["os_distribution"] = os_counts
        GLOBAL_STATS["top_users"] = top_users
        GLOBAL_STATS["sites"] = sorted(list(unique_sites))
        GLOBAL_STATS["reasons"] = reason_counts
        GLOBAL_STATS["site_reasons"] = site_reason_counts
        GLOBAL_STATS["last_updated"] = datetime.now()
        
        print(f"Global Stats Refreshed: {total_suspicious} suspicious, {len(os_counts)} OS types, {len(top_users)} top users, {len(unique_sites)} sites.")
        
    except Exception as e:
        import traceback
        print(f"Error refreshing global stats: {e}")
        traceback.print_exc()

import asyncio
from contextlib import asynccontextmanager
from .utils import google_search_whiteintel, check_leak_whiteintel, refresh_whiteintel_token_api

async def whiteintel_token_refresh_loop():
    """Background task to refresh WhiteIntel token every 30 minutes"""
    while True:
        try:
            print("Running scheduled WhiteIntel token refresh...")
            result = await refresh_whiteintel_token_api()
            if not result.get("success"):
                print(f"Scheduled token refresh failed: {result.get('message')}")
        except Exception as e:
            print(f"Error in WhiteIntel token refresh loop: {e}")
        # Sleep for 30 minutes
        await asyncio.sleep(30 * 60)

@asynccontextmanager
async def lifespan(app: FastAPI):
    # This runs on startup
    from threading import Thread
    t = Thread(target=refresh_global_stats, daemon=True)
    t.start()
    
    # Start the WhiteIntel token refresh background task
    token_task = asyncio.create_task(whiteintel_token_refresh_loop())
    
    yield
    
    # This runs on shutdown
    token_task.cancel()

# --- Re-initialize FastAPI app with lifespan ---
# (Note: In a real refactor we'd attach it at the top level, 
# but doing it here effectively works for this router.)
app.router.lifespan_context = lifespan

@app.post("/api/whiteintel/refresh-token")
async def force_refresh_whiteintel_token():
    """
    Manually trigger a refresh of the WhiteIntel API token.
    """
    result = await refresh_whiteintel_token_api()
    if result.get("success"):
        return {
            "status": "success",
            "message": result.get("message", "WhiteIntel token successfully refreshed."),
            "refreshed_count": result.get("refreshed_count", 0),
            "total_accounts": result.get("total_accounts", 0)
        }
    else:
        return {
            "status": "error",
            "message": result.get("message", "Failed to refresh WhiteIntel token."),
            "refreshed_count": result.get("refreshed_count", 0),
            "total_accounts": result.get("total_accounts", 0),
            "errors": result.get("errors", [])
        }

@app.get("/api/logs")
def get_logs(
    page: int = Query(1, ge=1), 
    size: int = Query(10, ge=1, le=1000), 
    search: Optional[str] = Query(None),
    only_suspicious: bool = Query(False),
    sort_by: str = Query("last_active"),
    order: str = Query("desc"),
    site: Optional[str] = Query(None),
    reason: Optional[str] = Query(None)
):
    try:
        # Calculate pagination offset
        # If filtering by reason, we must fetch everything from ES and paginate later
        from_val = 0 if reason else (page - 1) * size
        es_size = 10000 if reason else size

        # Build Query
        query = {
            "bool": {
                "must": []
            }
        }

        if only_suspicious:
            # Filter only users in the suspicious list
            suspicious_users = GLOBAL_STATS.get("suspicious_users", [])
            if not suspicious_users:
                # If no suspicious users found yet, prevent matching anything
                query["bool"]["must"].append({"term": {"user": "__NO_MATCH__"}})
            else:
                query["bool"]["must"].append({
                    "terms": {
                        "user.keyword": suspicious_users 
                    }
                })

        # Site Filter
        if site and site != "All":
             query["bool"]["must"].append({"term": {"useragent.site.keyword": site}})

        if search:
            search_clean = search.strip()
            query["bool"]["must"].append({
                "bool": {
                    "should": [
                        {"wildcard": {"user.keyword": {"value": f"*{search_clean}*", "case_insensitive": True}}},
                        {"wildcard": {"useragent.last_ip": {"value": f"*{search_clean}*", "case_insensitive": True}}}
                    ],
                    "minimum_should_match": 1
                }
            })
        elif not only_suspicious and not site: # Only add match_all if not strictly filtering
             query["bool"]["must"].append({"match_all": {}})

        # Sorting
        sort_query = []
        if sort_by == "summary" or sort_by == "device_count":
            # Sort by number of devices (array length)
            sort_query.append({
                "_script": {
                    "type": "number",
                    "script": {
                        "lang": "painless",
                        "source": "params['_source'].useragent.size()"
                    },
                    "order": order
                }
            })
        else:
            # Default sort (last_active)
            field = "@timestamp_update" if sort_by == "last_active" else sort_by
            sort_query.append({field: {"order": order, "missing": "_last"}})

        # Execute Search with Pagination
        response = es.search(
            index=INDEX_SUMMARY,
            body={
                "from": from_val,
                "size": es_size,
                "query": query,
                "sort": sort_query,
                "aggs": {
                    "total_devices": {"sum": {"field": "device_count"}}
                }
            }
        )

        total_hits = response['hits']['total']['value']
        hits = response['hits']['hits']
        total_devices = response['aggregations']['total_devices']['value']
        
        processed_users = []

        for hit in hits:
            user_doc = hit["_source"]
            doc_id = hit["_id"]
            doc_index = hit["_index"]
            username = user_doc.get("user", "Unknown")

            if not username or username in ["%{duser}", "Unknown"]:
                continue

            agents = user_doc.get("useragent", [])
            
            # Risk Analysis
            risk_map, status_map, severity_map = analyze_risk_and_status(agents, get_learning_sites())

            # Calculate User-Level Stats
            device_count = len(agents)
            
            suspicious_agents = []
            for a in agents:
                ua = a.get("agent", "")
                if ua in risk_map:
                    if site and site != "All" and a.get("site") != site:
                        continue
                    if reason and risk_map[ua] != reason:
                        continue
                    suspicious_agents.append(a)
            
            is_anomaly = len(suspicious_agents) > 0
            
            # Get Latest Activity
            latest_log = None
            if agents:
                latest_log = max(agents, key=lambda x: x.get("@tu", "") or "")
            
            last_active = latest_log.get("@tu") if latest_log else None
            last_ip = latest_log.get("last_ip", "N/A") if latest_log else "N/A"
            
            # Determine OS/Browser Summary
            active_os = "Unknown"
            if latest_log:
                ua_str = latest_log.get("agent", "")
                parsed = parse(ua_str)
                active_os = parsed.os.family
                if active_os == "Other": active_os = latest_log.get("device", "Unknown")

            # Collect Sites and Locations (with GeoIP fallback)
            sites = list(set(a.get("site") for a in agents if a.get("site")))
            locations = set()
            for a in agents:
                city = a.get("geo_city", "Unknown")
                country = a.get("geo_country", "Unknown")
                # GeoIP fallback: resolve from IP if geo data is missing
                if (not city or city == "Unknown") and (not country or country == "Unknown"):
                    ip = a.get("last_ip", "")
                    city, country = get_location_from_ip(ip)
                if city != "Unknown" and country != "Unknown" and city != "Private":
                    locations.add(f"{city}, {country}")
                elif country != "Unknown" and country != "Private":
                    locations.add(country)
            
            # Prepare Anomaly Details for Frontend (Fix for Approve Crash)
            anomaly_reason = None
            raw_data = {}
            display_site = "N/A"

            # Determine user-level max severity (critical > warning)
            max_severity = None
            if is_anomaly:
                # Find the first suspicious agent to display/action
                # We prioritize showing the most recent suspicious one if there are multiple
                if suspicious_agents:
                    # Check all anomalous agents for max severity
                    for sa in suspicious_agents:
                        sa_ua = sa.get("agent", "")
                        sev = severity_map.get(sa_ua, "warning")
                        if sev == "critical":
                            max_severity = "critical"
                            break
                        elif sev == "warning":
                            max_severity = "warning"
                    
                    # Sort by time descending
                    suspicious_agents.sort(key=lambda x: x.get("@tu") or "", reverse=True)
                    target_agent = suspicious_agents[0]
                    target_ua = target_agent.get("agent", "")
                    
                    anomaly_reason = risk_map.get(target_ua)
                    display_site = target_agent.get("site", "N/A")
                    
                    raw_data = {
                        "doc_id": doc_id,
                        "doc_index": doc_index,
                        "agent_string": target_ua,
                        "count": target_agent.get("count", 1)
                    }
            elif latest_log:
                display_site = latest_log.get("site", "N/A")
            elif sites:
                display_site = sites[0]

            user_summary = {
                "duser": username,
                "deviceCount": device_count,
                "is_anomaly": is_anomaly,
                "anomaly_reason": anomaly_reason, # Added field
                "anomaly_severity": max_severity,
                "raw_data": raw_data,             # Added field
                "last_active": last_active,
                "last_ip": last_ip,
                "last_ip_location": None,  # Will be enriched below
                "os": active_os,
                "allSites": sites,
                "site": display_site,             # Added field
                "allLocations": list(locations),
                "doc_id": doc_id,
                "doc_index": doc_index,
                # Flattened for table display compatibility
                "@timestamp": last_active, 
                "src": last_ip,
                "browser": f"{device_count} Active Devices"
            }
            
            # Enrich last_ip with GeoIP location
            if last_ip and last_ip != "N/A":
                ip_city, ip_country = get_location_from_ip(last_ip)
                if ip_city != "Unknown" and ip_country != "Unknown" and ip_city != "Private":
                    user_summary["last_ip_location"] = f"{ip_city}, {ip_country}"
                elif ip_country != "Unknown" and ip_country != "Private":
                    user_summary["last_ip_location"] = ip_country

            # Skip non-anomalous users when filtering for suspicious only
            if only_suspicious and not is_anomaly:
                continue

            processed_users.append(user_summary)

        # If filtering suspicious, refresh global stats in background to keep cache in sync
        if only_suspicious:
            from threading import Thread
            t = Thread(target=refresh_global_stats)
            t.start()

        # When filtering suspicious, use GLOBAL_STATS for accurate total count across all pages
        if only_suspicious and not (site and site != "All") and not search:
            # Use global suspicious count for pagination (covers all pages)
            actual_total = GLOBAL_STATS.get("suspicious", total_hits)
        else:
            # Heuristic: if we filtered out items in Python on the first page and exhausted the ES hits,
            # or if we are on page 1 and processed_users is less than size, we might know the exact total
            # actually if total_hits <= size, we definitely know the exact total is len(processed_users)
            if total_hits <= es_size:
                actual_total = len(processed_users)
            elif from_val == 0 and len(processed_users) == 0:
                # If ES returned hits but Python filtered ALL of them out on page 1,
                # it means there are 0 valid results to show. Return 0 to prevent the UI from
                # showing 'Page 1 of N' with an empty table ("No Threats Detected").
                actual_total = 0
            elif from_val == 0 and len(processed_users) < size:
                # If page 1 didn't fill up entirely, it likely means we exhausted the valid ones
                actual_total = len(processed_users)
            else:
                actual_total = total_hits

        if reason:
            actual_total = len(processed_users)
            processed_users = processed_users[(page - 1) * size : page * size]

        return {
            "data": processed_users,
            "total": actual_total,
            "page": page,
            "size": size,
            "total_pages": max(1, (actual_total + size - 1) // size),
            "stats": {
                "active_users": total_hits,
                "total_devices": total_devices,
                "suspicious": GLOBAL_STATS.get("suspicious", 0),
                "os_distribution": GLOBAL_STATS.get("os_distribution", {}),
                "top_users": GLOBAL_STATS.get("top_users", []),
                "sites": GLOBAL_STATS.get("sites", []),
                "reasons": GLOBAL_STATS.get("reasons", {}),
                "site_reasons": GLOBAL_STATS.get("site_reasons", {})
            }
        }

    except Exception as e:
        print(f"Error fetching logs: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/user/{user_id}")
def get_user_details(user_id: str):
    try:
        # Search for specific user
        query = {
            "query": {
                "term": {
                    "user.keyword": user_id
                }
            }
        }
        
        response = es.search(index=INDEX_SUMMARY, body=query)
        
        if response['hits']['total']['value'] == 0:
            raise HTTPException(status_code=404, detail="User not found")
            
        hit = response['hits']['hits'][0]
        user_doc = hit["_source"]
        doc_id = hit["_id"]
        doc_index = hit["_index"]
        
        agents = user_doc.get("useragent", [])
        risk_map, status_map, severity_map = analyze_risk_and_status(agents, get_learning_sites())
        
        detailed_logs = []
        
        for agent in agents:
            ua_string = agent.get("agent", "")
            timestamp = agent.get("@tu")
            
            # Parse User Agent
            parsed_ua = parse(ua_string)
            browser_name = f"{parsed_ua.browser.family} {parsed_ua.browser.version_string}".strip()
            
            simple_os = agent.get("device", "Unknown")
            if parsed_ua.device.family == "iPhone":
                simple_os = "iPhone"
            os_version = parsed_ua.os.version_string
            full_os = f"{simple_os} {os_version}".strip()
            
            is_suspicious = ua_string in risk_map
            
            detailed_logs.append({
                "@timestamp": timestamp,
                "duser": user_id,
                "browser": browser_name,
                "os": full_os,
                "src": agent.get("last_ip", "N/A"),
                "site": agent.get("site", "N/A"),
                "is_mobile": parsed_ua.is_mobile,
                "is_anomaly": is_suspicious,
                "anomaly_reason": risk_map.get(ua_string),
                "anomaly_severity": severity_map.get(ua_string),
                "verified": agent.get("verified", False),
                "device_status": status_map.get(ua_string, "Known Device"),
                "geo_city": agent.get("geo_city") if agent.get("geo_city") and agent.get("geo_city") != "Unknown" else get_location_from_ip(agent.get("last_ip", ""))[0],
                "geo_country": agent.get("geo_country") if agent.get("geo_country") and agent.get("geo_country") != "Unknown" else get_location_from_ip(agent.get("last_ip", ""))[1],
                "raw_data": {
                    "count": agent.get("count", 1),
                    "doc_id": doc_id,
                    "doc_index": doc_index,
                    "agent_string": ua_string
                }
            })
            
        # Sort logs by time desc
        detailed_logs.sort(key=lambda x: x["@timestamp"] or "", reverse=True)
        
        return {
            "data": detailed_logs
        }
        
    except HTTPException as he:
        raise he
    except Exception as e:
        print(f"Error fetching user details: {e}")
        raise HTTPException(status_code=500, detail=str(e))
class CheckRequest(BaseModel):
    user: str
    site: str
@app.post("/api/O365/check")
def get_check(payload: Dict[str, Any] = Body(...)):
    """
    API ตรวจสอบสถานะ Device
    - ถ้าเจอ Anomaly: Return ข้อมูลเต็มของ Device นั้น (ไม่แสดง Device ปกติ)
    - ถ้าไม่เจอ Anomaly: Return {"is_anomaly": False}
    """
    target_user = payload.get("user")
    target_site = payload.get("site")

    # 1. Validate
    if not all([target_user, target_site]):
        return {
            "found": False, 
            "message": "Missing required fields. Please provide 'user' and 'site'."
        }

    # 2. Query Elasticsearch
    query = {
        "size": 1,
        "query": {"term": {"user.keyword": target_user}}
    }

    try:
        resp = es.search(index=INDEX_SUMMARY, body=query)
        
        # ถ้าไม่เจอ User เลย
        if resp['hits']['total']['value'] == 0:
             return {"found": False, "message": f"User '{target_user}' not found in database."}

        doc = resp['hits']['hits'][0]['_source']
        agents_list = doc.get("useragent", [])

        # Calculate Risk & Status
        risk_map, status_map, severity_map = analyze_risk_and_status(agents_list, get_learning_sites())

        # 3. วนลูปหาเฉพาะ Device ที่เป็น Anomaly
        anomalous_devices = []

        for item in agents_list:
            # เช็ค Site
            if item.get("site", "") != target_site:
                continue
            
            ua_str = item.get("agent", "")
            
            # เช็คว่าเป็น Anomaly หรือไม่?
            # ถ้าเป็น (อยู่ใน risk_map) -> เก็บข้อมูลเต็ม
            if ua_str in risk_map:
                anomalous_devices.append({
                    "agent_string": ua_str,
                    "@tc": item.get("@tc", "N/A"),
                    "@tu": item.get("@tu", "N/A"),
                    "last_ip": item.get("last_ip", "N/A"),
                    "device_type": item.get("device", "Unknown"),
                    "status": status_map.get(ua_str, "Known Device"),
                    "is_anomaly": True,
                    "anomaly_reason": risk_map.get(ua_str, None),
                    "anomaly_severity": severity_map.get(ua_str, "warning")
                })
            # ถ้าไม่เป็น (Else) -> ไม่ต้องทำอะไร (ข้ามไปเลย ตามโจทย์ "ตัวที่ไม่มีปัญหาไม่ต้อง")
            
        # 4. ส่งผลลัพธ์กลับ
        if anomalous_devices:
            # กรณี: เจอตัวที่มีปัญหา (ส่ง List ของตัวที่มีปัญหา พร้อมข้อมูลเต็ม)
            return {
                "found": True,
                "is_anomaly": True,
                "query": {
                    "user": target_user,
                    "site": target_site
                },
                "count": len(anomalous_devices),
                "results": anomalous_devices
            }
        else:
            # กรณี: ไม่เจอ Anomaly เลย (หรือ Device ปกติทั้งหมด)
            return {
                "is_anomaly": False,
                "message": "No anomalies detected."
            }

    except Exception as e:
        print(f"Check Error: {e}")
        return {"found": False, "error": str(e)}

class WhiteIntelCheckRequest(BaseModel):
    user: str

@app.post("/api/whiteintel/check")
def check_whiteintel_api(payload: WhiteIntelCheckRequest):
    """
    API ตรวจสอบประวัติหลุดของ User ใน WhiteIntel
    ผลจะถูกบันทึกลง server-side cache อัตโนมัติ
    """
    target_user = payload.user
    if not target_user:
        return {"found": False, "message": "Missing required field 'user'."}

    try:
        whiteintel_result = check_leak_whiteintel(target_user)
        wi_found_status = False
        if whiteintel_result:
            if whiteintel_result.get("found"):
                wi_found_status = True
            elif not whiteintel_result.get("found") and whiteintel_result.get("message", "") != "No leak found on WhiteIntel.":
                if "limit" in whiteintel_result.get("message", "").lower():
                    wi_found_status = "limit"
                else:
                    wi_found_status = "expired"

        # Auto-save result to server-side cache
        status_str = "not_found"
        if wi_found_status is True:
            status_str = "found"
        elif wi_found_status == "limit":
            status_str = "limit"
        elif wi_found_status == "expired":
            status_str = "expired"
        save_wi_status(target_user, status_str)

        return {
            "WI_found": wi_found_status,
            "whiteintel": whiteintel_result
        }
    except Exception as e:
        print(f"WhiteIntel Check Error: {e}")
        save_wi_status(target_user, "error")
        return {"WI_found": "error", "error": str(e)}

@app.get("/api/whiteintel/statuses")
def get_whiteintel_statuses():
    """
    Return all cached WI check statuses.
    Frontend ใช้แทน localStorage เพื่อให้ข้อมูลถูก share ข้าม browser
    """
    all_statuses = load_wi_statuses()
    # Return simplified format: { email: status_string }
    simple = {}
    for email, info in all_statuses.items():
        if isinstance(info, dict):
            simple[email] = info.get("status", "error")
        else:
            simple[email] = str(info)
    return {"statuses": simple}

class DeleteLogRequest(BaseModel):
    doc_id: str
    doc_index: str
    agent: str
    timestamp: str

@app.delete("/api/logs/delete")
def delete_log(payload: DeleteLogRequest):
    """
    Delete a specific log entry (user agent) from a user's document.
    Identified by doc_id, agent string, and timestamp.
    """
    try:
        # 1. Get the document using the concrete index name provided
        # This prevents "wildcards not allowed" error in es.get()
        doc = es.get(index=payload.doc_index, id=payload.doc_id)
        source = doc['_source']
        user_agents = source.get('useragent', [])
        
        # 2. Filter out the entry to delete
        # We match by both 'agent' string and '@tu' (timestamp) to be precise
        new_agents = []
        deleted = False
        
        for agent in user_agents:
            # Check if this is the agent we want to delete
            if agent.get('agent') == payload.agent and agent.get('@tu') == payload.timestamp:
                deleted = True
                continue # Skip adding this to new list
            new_agents.append(agent)
            
        if not deleted:
            raise HTTPException(status_code=404, detail="Log entry not found in document")
            
        # 3. Update the document with the new list
        update_body = {
            "doc": {
                "useragent": new_agents
            }
        }
        
        
        es.update(index=payload.doc_index, id=payload.doc_id, body=update_body)
        
        return {"status": "success", "message": "Log entry deleted successfully"}

    except Exception as e:
        print(f"Delete Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/logs/approve")
def approve_log(payload: ApproveLogRequest):
    """
    Approve a specific log entry (user agent) from a user's document.
    Identified by doc_id and agent string.
    Sets 'approved' = True for that agent.
    """
    try:
        # 1. Get the document
        doc = es.get(index=payload.doc_index, id=payload.doc_id)
        source = doc['_source']
        user_agents = source.get('useragent', [])
        
        # 2. Find and update the agent
        updated = False
        for agent in user_agents:
            if agent.get('agent') == payload.agent:
                agent['approved'] = True
                updated = True
                # We don't break because there might be multiple entries for same UA string 
                # (though usually logic merges them, better safe to approve all instances of this UA string for this user)
        
        if not updated:
            raise HTTPException(status_code=404, detail="Log entry not found in document")
            
        # 3. Update the document
        update_body = {
            "doc": {
                "useragent": user_agents
            }
        }
        
        es.update(index=payload.doc_index, id=payload.doc_id, body=update_body)
        
        # Refresh global stats in background to keep cache in sync
        from threading import Thread
        t = Thread(target=refresh_global_stats)
        t.start()
        
        return {"status": "success", "message": "Log approved successfully"}

    except Exception as e:
        print(f"Approve Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

class VerifyLogRequest(BaseModel):
    doc_id: str
    doc_index: str
    agent: str

@app.post("/api/logs/verify")
def verify_log(payload: VerifyLogRequest):
    """
    Verify a specific log entry (mark as investigated).
    Sets 'verified' = True for that agent. Data stays in the system.
    """
    try:
        doc = es.get(index=payload.doc_index, id=payload.doc_id)
        source = doc['_source']
        user_agents = source.get('useragent', [])
        
        updated = False
        for agent in user_agents:
            if agent.get('agent') == payload.agent:
                agent['verified'] = True
                updated = True
        
        if not updated:
            raise HTTPException(status_code=404, detail="Log entry not found in document")
            
        es.update(index=payload.doc_index, id=payload.doc_id, body={
            "doc": {"useragent": user_agents}
        })
        
        from threading import Thread
        t = Thread(target=refresh_global_stats)
        t.start()
        
        return {"status": "success", "message": "Log verified successfully"}

    except Exception as e:
        print(f"Verify Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/logs/unverify")
def unverify_log(payload: VerifyLogRequest):
    """
    Unverify a specific log entry (revert back to trigger/anomaly state).
    Sets 'verified' = False for that agent.
    """
    try:
        doc = es.get(index=payload.doc_index, id=payload.doc_id)
        source = doc['_source']
        user_agents = source.get('useragent', [])
        
        updated = False
        for agent in user_agents:
            if agent.get('agent') == payload.agent:
                agent['verified'] = False
                updated = True
        
        if not updated:
            raise HTTPException(status_code=404, detail="Log entry not found in document")
            
        es.update(index=payload.doc_index, id=payload.doc_id, body={
            "doc": {"useragent": user_agents}
        })
        
        from threading import Thread
        t = Thread(target=refresh_global_stats)
        t.start()
        
        return {"status": "success", "message": "Log unverified successfully"}

    except Exception as e:
        print(f"Unverify Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

class ApproveSiteRequest(BaseModel):
    site: str

@app.post("/api/logs/approve_site")
def approve_site(payload: ApproveSiteRequest):
    """
    Approve ALL devices in a specific site.
    Uses Python-side update (search → modify → save) for reliability.
    """
    try:
        # 1. Search for all documents that have useragent entries with this site
        query = {
            "size": 10000,
            "query": {
                "bool": {
                    "should": [
                        {"term": {"useragent.site.keyword": payload.site}},
                        {"term": {"useragent.site": payload.site}}
                    ],
                    "minimum_should_match": 1
                }
            }
        }
        
        response = es.search(index=INDEX_SUMMARY, body=query)
        hits = response["hits"]["hits"]
        
        if not hits:
            return {
                "status": "success",
                "updated": 0,
                "message": f"No documents found with site '{payload.site}'"
            }
        
        # 2. Update each document in Python (reliable approach, same as approve_log)
        updated_count = 0
        for hit in hits:
            doc_id = hit["_id"]
            doc_index = hit["_index"]
            source = hit["_source"]
            user_agents = source.get("useragent", [])
            
            # Track if any agent in this document was updated
            doc_updated = False
            for agent in user_agents:
                if agent.get("site") == payload.site and not agent.get("approved"):
                    agent["approved"] = True
                    doc_updated = True
            
            if doc_updated:
                es.update(index=doc_index, id=doc_id, body={
                    "doc": {"useragent": user_agents}
                })
                updated_count += 1
        
        # 3. Trigger refresh of global stats to update the dashboard counts
        from threading import Thread
        t = Thread(target=refresh_global_stats)
        t.start()

        return {
            "status": "success", 
            "updated": updated_count,
            "message": f"Approved all devices in site '{payload.site}'"
        }

    except Exception as e:
        print(f"Bulk Approve Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# ==========================================
# SITE MANAGEMENT
# ==========================================
import json

MANAGED_SITES_FILE = os.path.join(os.path.dirname(__file__), "..", "data", "managed_sites.json")
WI_STATUS_FILE = os.path.join(os.path.dirname(__file__), "..", "data", "wi_statuses.json")
BKK_TZ = timezone(timedelta(hours=7))

# ==========================================
# WI STATUS CACHE (Server-side)
# ==========================================

def load_wi_statuses() -> dict:
    """Load WI check statuses from persistent JSON file."""
    try:
        if os.path.exists(WI_STATUS_FILE):
            with open(WI_STATUS_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data.get("statuses", {})
    except Exception as e:
        print(f"Error loading WI statuses: {e}")
    return {}

def save_wi_status(email: str, status: str):
    """Save a single WI check result to the persistent JSON file."""
    try:
        os.makedirs(os.path.dirname(WI_STATUS_FILE), exist_ok=True)
        statuses = load_wi_statuses()
        statuses[email] = {
            "status": status,
            "checked_at": datetime.now(BKK_TZ).isoformat()
        }
        with open(WI_STATUS_FILE, "w", encoding="utf-8") as f:
            json.dump({"statuses": statuses}, f, indent=2, ensure_ascii=False)
    except Exception as e:
        print(f"Error saving WI status: {e}")

def get_learning_sites() -> set:
    """Get set of site names currently in learning period."""
    sites = load_managed_sites()
    now = datetime.now(BKK_TZ)
    result = set()
    for site in sites:
        added_at = site.get("added_at")
        learning_days = site.get("learning_days", 0)
        if added_at and learning_days > 0:
            try:
                added_dt = datetime.fromisoformat(added_at)
                if (now - added_dt).total_seconds() < learning_days * 86400:
                    result.add(site.get("name", ""))
            except Exception:
                pass
    return result

def load_managed_sites() -> list[dict]:
    """Load managed sites from persistent JSON file. Each site is {name, index}."""
    try:
        if os.path.exists(MANAGED_SITES_FILE):
            with open(MANAGED_SITES_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data.get("sites", [])
    except Exception as e:
        print(f"Error loading managed sites: {e}")
    return []

def save_managed_sites(sites: list[dict]):
    """Save managed sites to persistent JSON file."""
    try:
        os.makedirs(os.path.dirname(MANAGED_SITES_FILE), exist_ok=True)
        sorted_sites = sorted(sites, key=lambda x: x.get("name", ""))
        with open(MANAGED_SITES_FILE, "w", encoding="utf-8") as f:
            json.dump({"sites": sorted_sites}, f, indent=2, ensure_ascii=False)
    except Exception as e:
        print(f"Error saving managed sites: {e}")

@app.get("/api/sites")
def get_sites():
    """Get all sites (auto-detected from Elasticsearch + manually managed)."""
    managed = load_managed_sites()
    now = datetime.now(BKK_TZ)
    
    # Compute is_learning for each managed site
    for site in managed:
        added_at = site.get("added_at")
        learning_days = site.get("learning_days", 0)
        if added_at and learning_days > 0:
            try:
                added_dt = datetime.fromisoformat(added_at)
                remaining = (added_dt + timedelta(days=learning_days) - now).total_seconds()
                site["is_learning"] = remaining > 0
                site["learning_remaining_days"] = max(0, int(remaining / 86400))
            except Exception:
                site["is_learning"] = False
                site["learning_remaining_days"] = 0
        else:
            site["is_learning"] = False
            site["learning_remaining_days"] = 0
    
    # Auto-detected sites from ES (just names)
    auto_site_names = set(GLOBAL_STATS.get("sites", []))
    # Managed site names
    managed_names = set(s.get("name", "") for s in managed)
    # Build result: managed sites keep their index, auto-detected sites get index=""
    result = list(managed)
    for auto_name in auto_site_names:
        if auto_name not in managed_names:
            result.append({"name": auto_name, "index": "", "is_learning": False, "learning_remaining_days": 0})
    result.sort(key=lambda x: x.get("name", ""))
    return {"sites": result}

class AddSiteRequest(BaseModel):
    name: str
    index: str = ""
    learning_days: int = 0

@app.post("/api/sites")
def add_site(payload: AddSiteRequest):
    """Add a new site to the managed sites list."""
    site_name = payload.name.strip().upper()
    site_index = payload.index.strip()
    learning_days = max(0, payload.learning_days)  # Ensure non-negative
    if not site_name:
        raise HTTPException(status_code=400, detail="Site name cannot be empty")
    
    managed = load_managed_sites()
    existing_names = [s.get("name", "") for s in managed]
    if site_name in existing_names:
        raise HTTPException(status_code=409, detail=f"Site '{site_name}' already exists")
    
    managed.append({
        "name": site_name,
        "index": site_index,
        "added_at": datetime.now(BKK_TZ).isoformat(),
        "learning_days": learning_days
    })
    save_managed_sites(managed)
    
    # Also update GLOBAL_STATS in memory
    current_sites = set(GLOBAL_STATS.get("sites", []))
    current_sites.add(site_name)
    GLOBAL_STATS["sites"] = sorted(list(current_sites))
    
    return {"status": "success", "message": f"Site '{site_name}' added", "sites": load_managed_sites()}

@app.delete("/api/sites/{site_name}")
def delete_site(site_name: str):
    """Remove a site from the managed sites list."""
    site_name_upper = site_name.strip().upper()
    
    managed = load_managed_sites()
    managed = [s for s in managed if s.get("name", "") != site_name_upper]
    save_managed_sites(managed)
    
    # Also update GLOBAL_STATS in memory
    current_sites = set(GLOBAL_STATS.get("sites", []))
    current_sites.discard(site_name_upper)
    GLOBAL_STATS["sites"] = sorted(list(current_sites))
    
    return {"status": "success", "message": f"Site '{site_name_upper}' removed", "sites": load_managed_sites()}

# ==========================================
# GeoIP Lookup API
# ==========================================
class GeoLookupRequest(BaseModel):
    ip: str

@app.post("/api/geo/lookup")
def geo_lookup(payload: GeoLookupRequest):
    """Resolve an IP address to city/country using GeoLite2 database."""
    ip = payload.ip.strip()
    if not ip:
        return {"ip": ip, "city": "Unknown", "country": "Unknown", "location": None}
    
    city, country = get_location_from_ip(ip)
    location = None
    if city != "Unknown" and country != "Unknown" and city != "Private":
        location = f"{city}, {country}"
    elif country != "Unknown" and country != "Private":
        location = country
    
    return {
        "ip": ip,
        "city": city,
        "country": country,
        "location": location
    }
