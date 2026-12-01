"""Run locally to validate and save an Apify token without putting it in shell history."""
import getpass
import json
import subprocess
import sys
import urllib.error
import urllib.request


def main():
    token = getpass.getpass("Paste the full Apify token (hidden), then press Enter: ").strip()
    if not token.startswith("apify_api_") or not token.removeprefix("apify_api_").isalnum():
        print("Nothing saved. Copy the full token value from Apify, starting with apify_api_. Do not paste a name, masked preview, command, or quotes.")
        return 1

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    request = urllib.request.Request("https://api.apify.com/v2/acts/apify~instagram-search-scraper", headers={"Authorization": "Bearer " + token, "User-Agent": "Peebee-Stream-Importer/1.0"})
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=30) as response:
            actor = json.load(response)
            if not actor.get("data", {}).get("id"):
                print("Nothing saved. Apify did not return a valid Actor response.")
                return 1
    except urllib.error.HTTPError as error:
        print(f"Nothing saved. Apify returned HTTP {error.code}. Check the token is active and permits reading/running Actors.")
        return 1
    except (OSError, ValueError):
        print("Nothing saved. Could not verify the token with Apify.")
        return 1
    result = subprocess.run(["gh", "secret", "set", "STREAM_IMPORT_APIFY_TOKEN", "--repo", "Peebee-Application/Peebee"], input=token, text=True, capture_output=True)
    if result.returncode:
        print("GitHub could not save the secret. Run gh auth status to check repository access, then retry.")
        return 1
    print("Token verified and STREAM_IMPORT_APIFY_TOKEN saved. The old value has been replaced.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyboardInterrupt, EOFError):
        print("\nCancelled; nothing saved.")
        sys.exit(1)
