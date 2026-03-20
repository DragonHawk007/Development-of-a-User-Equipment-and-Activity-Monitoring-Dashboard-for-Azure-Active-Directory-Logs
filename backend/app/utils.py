import urllib.parse
import requests
from bs4 import BeautifulSoup
import os
import time
import json

# Rate limit tracking for WhiteIntel API
LAST_WHITEINTEL_CHECK = 0
WHITEINTEL_RATE_LIMIT_SECONDS = 1  # Reduced: round-robin across 15 accounts spreads the load

def google_search_whiteintel(email: str) -> str:
    """
    Generates a Google Search URL for the email address associated with WhiteIntel.
    """
    query = f'site:whiteintel.io "{email}"'
    encoded_query = urllib.parse.quote_plus(query)
    return f"https://www.google.com/search?q={encoded_query}"

async def refresh_whiteintel_token_api() -> dict:
    """
    Reads ALL accounts from whiteintel_accounts.json,
    calls the WhiteIntel login API for each, and saves all valid JWT tokens
    to whiteintel_token.json for rotation.
    Returns a dict with: success (bool), message (str), refreshed_count, total_accounts, errors (list)
    """
    import httpx
    
    base_dir = os.path.dirname(os.path.abspath(__file__))
    accounts_file = os.path.join(base_dir, "..", "whiteintel_accounts.json")
    token_file = os.path.join(base_dir, "..", "whiteintel_token.json")
    
    if not os.path.exists(accounts_file):
        msg = f"WhiteIntel auto-refresh: accounts file not found at {os.path.abspath(accounts_file)}"
        print(msg)
        return {"success": False, "message": msg, "refreshed_count": 0, "total_accounts": 0, "errors": [msg]}
        
    try:
        with open(accounts_file, "r") as f:
            accounts = json.load(f)
            
        if not accounts:
            msg = "WhiteIntel auto-refresh: no accounts configured in whiteintel_accounts.json."
            print(msg)
            return {"success": False, "message": msg, "refreshed_count": 0, "total_accounts": 0, "errors": [msg]}
        
        url = "https://whiteintel.io/api/regular/app/login_handler_v5.php"
        headers = {
            "Accept": "application/json, text/plain, */*",
            "Content-Type": "application/json",
            "Origin": "https://platform.whiteintel.io",
            "Referer": "https://platform.whiteintel.io/"
        }
        
        valid_tokens = []
        errors = []
        
        async with httpx.AsyncClient() as client:
            for i, account in enumerate(accounts):
                email = account.get("email")
                password = account.get("password")
                
                if not email or not password:
                    err = f"Account #{i+1}: empty credentials, skipped."
                    print(f"WhiteIntel auto-refresh: {err}")
                    errors.append(err)
                    continue
                
                try:
                    payload = {"email": email, "password": password}
                    response = await client.post(url, json=payload, headers=headers, timeout=15.0)
                    response.raise_for_status()
                    data = response.json()
                    
                    if data.get("status") == "success" and "token" in data:
                        valid_tokens.append({
                            "email": email,
                            "token": data["token"]
                        })
                        print(f"WhiteIntel token refreshed: {email} (#{i+1}/{len(accounts)})")
                    else:
                        err = f"{email}: login failed — {data}"
                        print(f"WhiteIntel login failed for {email}: {data}")
                        errors.append(err)
                except Exception as e:
                    err = f"{email}: {str(e)}"
                    print(f"WhiteIntel login error for {email}: {e}")
                    errors.append(err)
                
                # Small delay between logins to avoid rate limiting
                if i < len(accounts) - 1:
                    import asyncio
                    await asyncio.sleep(2)
        
        if valid_tokens:
            # Preserve current_index if it exists and is valid
            current_index = 0
            if os.path.exists(token_file):
                try:
                    with open(token_file, "r") as f:
                        old_data = json.load(f)
                    old_index = old_data.get("current_index", 0)
                    if old_index < len(valid_tokens):
                        current_index = old_index
                except:
                    pass
            
            with open(token_file, "w") as f:
                json.dump({
                    "tokens": valid_tokens,
                    "current_index": current_index
                }, f, indent=2)
            msg = f"{len(valid_tokens)}/{len(accounts)} tokens refreshed successfully."
            print(f"WhiteIntel: {msg}")
            return {"success": True, "message": msg, "refreshed_count": len(valid_tokens), "total_accounts": len(accounts), "errors": errors}
        else:
            msg = f"No tokens could be refreshed (0/{len(accounts)} succeeded)."
            print(f"WhiteIntel auto-refresh: {msg}")
            return {"success": False, "message": msg, "refreshed_count": 0, "total_accounts": len(accounts), "errors": errors}
            
    except Exception as e:
        import traceback
        msg = f"WhiteIntel auto-refresh error: {str(e)}"
        print(msg)
        traceback.print_exc()
        return {"success": False, "message": msg, "refreshed_count": 0, "total_accounts": 0, "errors": [str(e)]}


def _refresh_tokens_sync() -> bool:
    """
    Synchronous version of token refresh.
    Used by check_leak_whiteintel when all tokens are exhausted mid-check.
    """
    base_dir = os.path.dirname(os.path.abspath(__file__))
    accounts_file = os.path.join(base_dir, "..", "whiteintel_accounts.json")
    token_file = os.path.join(base_dir, "..", "whiteintel_token.json")
    
    if not os.path.exists(accounts_file):
        print("WhiteIntel sync-refresh: accounts file not found.")
        return False
    
    try:
        with open(accounts_file, "r") as f:
            accounts = json.load(f)
        
        if not accounts:
            return False
        
        url = "https://whiteintel.io/api/regular/app/login_handler_v5.php"
        headers = {
            "Accept": "application/json, text/plain, */*",
            "Content-Type": "application/json",
            "Origin": "https://platform.whiteintel.io",
            "Referer": "https://platform.whiteintel.io/"
        }
        
        valid_tokens = []
        
        for i, account in enumerate(accounts):
            email = account.get("email")
            password = account.get("password")
            
            if not email or not password:
                continue
            
            try:
                resp = requests.post(url, json={"email": email, "password": password}, headers=headers, timeout=15)
                resp.raise_for_status()
                data = resp.json()
                
                if data.get("status") == "success" and "token" in data:
                    valid_tokens.append({"email": email, "token": data["token"]})
                    print(f"WhiteIntel sync-refresh: {email} OK (#{i+1}/{len(accounts)})")
                else:
                    print(f"WhiteIntel sync-refresh: {email} failed: {data}")
            except Exception as e:
                print(f"WhiteIntel sync-refresh: {email} error: {e}")
            
            # Small delay between logins
            if i < len(accounts) - 1:
                time.sleep(2)
        
        if valid_tokens:
            with open(token_file, "w") as f:
                json.dump({"tokens": valid_tokens, "current_index": 0}, f, indent=2)
            print(f"WhiteIntel sync-refresh: {len(valid_tokens)}/{len(accounts)} tokens refreshed.")
            return True
        
        return False
    except Exception as e:
        print(f"WhiteIntel sync-refresh error: {e}")
        return False


def check_leak_whiteintel(email: str, _is_retry: bool = False) -> dict:
    global LAST_WHITEINTEL_CHECK
    
    # Enforce rate limit
    now = time.time()
    time_since_last = now - LAST_WHITEINTEL_CHECK
    if time_since_last < WHITEINTEL_RATE_LIMIT_SECONDS:
        sleep_time = WHITEINTEL_RATE_LIMIT_SECONDS - time_since_last
        print(f"Rate limiting WhiteIntel API. Sleeping for {sleep_time:.2f} seconds...")
        time.sleep(sleep_time)
        
    token_file = os.path.join(os.path.dirname(__file__), "..", "whiteintel_token.json")

    # If token doesn't exist, we can't check
    if not os.path.exists(token_file):
        return {
            "found": False,
            "message": "whiteintel_token.json not found. Token will be automatically fetched soon."
        }

    try:
        with open(token_file, "r") as f:
            token_data = json.load(f)
        
        # Support new multi-token format AND legacy single-token format
        if "tokens" in token_data:
            tokens_list = token_data["tokens"]
            current_index = token_data.get("current_index", 0)
        elif "token" in token_data:
            # Legacy format: single token
            tokens_list = [{"email": "legacy", "token": token_data["token"]}]
            current_index = 0
        else:
            return {
                "found": False,
                "message": "No tokens available in whiteintel_token.json."
            }
        
        if not tokens_list:
            return {
                "found": False,
                "message": "Token list is empty in whiteintel_token.json."
            }

        api_url = "https://whiteintel.io/api/regular/app/v2/globalsearch/global_search_v4.php"
        payload = {
            "query": email,
            "searchType": "emailAddress",
            "filters": [],
            "page": 1
        }
        
        # Try tokens starting from current_index, rotating on failure
        attempts = 0
        max_attempts = len(tokens_list)
        limit_count = 0
        
        while attempts < max_attempts:
            idx = (current_index + attempts) % len(tokens_list)
            token_entry = tokens_list[idx]
            token = token_entry.get("token", "")
            account_email = token_entry.get("email", "unknown")
            
            if not token:
                attempts += 1
                continue
            
            headers = {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Accept": "application/json",
                "Content-Type": "application/json",
                "Origin": "https://platform.whiteintel.io",
                "Referer": "https://platform.whiteintel.io/",
                "Authorization": f"Bearer {token}"
            }

            try:
                resp = requests.post(api_url, json=payload, headers=headers, timeout=15)
                
                if resp.status_code == 403:
                    try:
                        error_data = resp.json()
                        error_msg = error_data.get("message", "").lower()
                        if "limit" in error_msg or "upgrade" in error_msg:
                            print(f"WhiteIntel daily limit reached for {account_email} (index {idx}), trying next...")
                            limit_count += 1
                        else:
                            print(f"WhiteIntel token expired or forbidden for {account_email} (index {idx}), trying next: {error_data}")
                    except Exception:
                        print(f"WhiteIntel 403 for {account_email} (index {idx}), trying next...")
                        
                    attempts += 1
                    continue
                
                resp.raise_for_status()
                data = resp.json()
                
                LAST_WHITEINTEL_CHECK = time.time()
                
                # Update current_index to use this working token next time (round-robin: advance to next)
                next_index = (idx + 1) % len(tokens_list)
                _update_token_index(token_file, next_index)
                
                results = data.get("results", [])
                
                if results:
                    return {
                        "found": True,
                        "message": f"⚠️ Potential leak found! {len(results)} result(s) on WhiteIntel.",
                        "data": results,
                        "raw_response": data,
                        "checked_by": account_email
                    }
                else:
                    return {
                        "found": False,
                        "message": "No leak found on WhiteIntel.",
                        "checked_by": account_email
                    }
                    
            except requests.exceptions.HTTPError as e:
                if "403" in str(e):
                    print(f"WhiteIntel 403 for {account_email} (index {idx}), trying next...")
                    attempts += 1
                    continue
                raise
        
        # Check if all actual tries failed due to daily limits
        # (limit_count could be less than max_attempts if some tokens were just empty strings)
        valid_tokens_count = sum(1 for t in tokens_list if t.get("token"))
        if limit_count > 0 and limit_count >= valid_tokens_count:
            return {
                "found": False,
                "message": f"Could not auto-check WhiteIntel API: all {valid_tokens_count} accounts have reached their daily free search limit."
            }

        # All tokens exhausted — auto-refresh and retry once
        if not _is_retry:
            print(f"All {len(tokens_list)} tokens exhausted. Auto-refreshing...")
            refreshed = _refresh_tokens_sync()
            if refreshed:
                print("Tokens refreshed! Retrying check...")
                return check_leak_whiteintel(email, _is_retry=True)
        
        return {
            "found": False,
            "message": f"Could not auto-check WhiteIntel API: all {len(tokens_list)} tokens expired (auto-refresh attempted)."
        }

    except Exception as e:
        return {
            "found": False,
            "message": f"Could not auto-check WhiteIntel API: {str(e)}"
        }


def _update_token_index(token_file: str, new_index: int):
    """Helper to update current_index in whiteintel_token.json for round-robin rotation."""
    try:
        with open(token_file, "r") as f:
            data = json.load(f)
        data["current_index"] = new_index
        with open(token_file, "w") as f:
            json.dump(data, f, indent=2)
    except Exception as e:
        print(f"Warning: could not update token index: {e}")

