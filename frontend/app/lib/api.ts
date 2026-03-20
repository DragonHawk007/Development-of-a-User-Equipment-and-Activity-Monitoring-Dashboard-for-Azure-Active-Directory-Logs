/**
 * Returns the API base URL dynamically based on the current browser hostname.
 * This allows the app to work when accessed from any machine on the network.
 */
export function getApiBaseUrl(): string {
    if (typeof window !== "undefined") {
        return `http://${window.location.hostname}:8000`;
    }
    // Fallback for SSR
    return "http://localhost:8000";
}
