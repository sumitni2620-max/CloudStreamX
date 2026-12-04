export interface WebDAVItem {
  href: string;
  name: string;
  isDirectory: boolean;
  size: number;
  lastModified: string;
}

export class WebDAVService {
  /**
   * Tests connection to a WebDAV server
   */
  static async testConnection(
    serverUrl: string,
    username?: string,
    password?: string
  ): Promise<boolean> {
    const headers: Record<string, string> = {
      Depth: "0",
    };

    if (username && password) {
      headers["Authorization"] = `Basic ${btoa(`${username}:${password}`)}`;
    }

    try {
      const res = await fetch(serverUrl, {
        method: "PROPFIND",
        headers,
      });

      return res.status === 207 || res.status === 200;
    } catch (err) {
      // In web browser, PROPFIND may trigger preflight; in Electron it works directly
      console.warn("WebDAV PROPFIND failed, attempting GET probe:", err);
      try {
        const getRes = await fetch(serverUrl, {
          method: "GET",
          headers,
        });
        return getRes.ok || getRes.status === 401; // Reachable
      } catch {
        return false;
      }
    }
  }

  /**
   * Builds the authenticated stream URL for WebDAV media
   */
  static getStreamUrl(
    fileUrl: string,
    username?: string,
    password?: string
  ): string {
    if (username && password) {
      try {
        const urlObj = new URL(fileUrl);
        urlObj.username = encodeURIComponent(username);
        urlObj.password = encodeURIComponent(password);
        return urlObj.toString();
      } catch {
        return fileUrl;
      }
    }
    return fileUrl;
  }
}
