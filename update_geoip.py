import requests
import gzip
import shutil
import os
import datetime

# Configuration
DB_URL_TEMPLATE = "https://download.db-ip.com/free/dbip-city-lite-{year}-{month}.mmdb.gz"
TARGET_DIR = os.path.join(os.getcwd(), "backend", "app", "data")
TARGET_FILE = os.path.join(TARGET_DIR, "GeoLite2-City.mmdb")

def download_file(url, target_path):
    print(f"Downloading from {url}...")
    try:
        response = requests.get(url, stream=True)
        if response.status_code == 200:
            with open(target_path, 'wb') as f:
                response.raw.decode_content = True
                shutil.copyfileobj(response.raw, f)
            print("Download successful.")
            return True
        else:
            print(f"Failed to download. Status code: {response.status_code}")
            return False
    except Exception as e:
        print(f"Error downloading: {e}")
        return False

def extract_gz(source_path, target_path):
    print(f"Extracting {source_path} to {target_path}...")
    try:
        with gzip.open(source_path, 'rb') as f_in:
            with open(target_path, 'wb') as f_out:
                shutil.copyfileobj(f_in, f_out)
        print("Extraction successful.")
        return True
    except Exception as e:
        print(f"Error extracting: {e}")
        return False

def main():
    # Ensure target directory exists
    os.makedirs(TARGET_DIR, exist_ok=True)
    
    # Try current month and previous month
    now = datetime.datetime.now()
    dates_to_try = [
        now,
        now.replace(day=1) - datetime.timedelta(days=1)
    ]
    
    temp_gz = os.path.join(TARGET_DIR, "temp_geo.mmdb.gz")
    
    success = False
    for date in dates_to_try:
        month_str = date.strftime("%m")
        year_str = date.strftime("%Y")
        url = DB_URL_TEMPLATE.format(year=year_str, month=month_str)
        
        print(f"Attempting to download for {year_str}-{month_str}...")
        if download_file(url, temp_gz):
            if extract_gz(temp_gz, TARGET_FILE):
                success = True
                break
            
    if success:
        print(f"Successfully updated GeoIP database at {TARGET_FILE}")
        # Clean up
        if os.path.exists(temp_gz):
            os.remove(temp_gz)
    else:
        print("Failed to update GeoIP database.")

if __name__ == "__main__":
    main()
