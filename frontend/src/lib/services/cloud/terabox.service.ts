export interface AlistFileItem {
  name: string;
  size: number;
  is_dir: boolean;
  modified: string;
  sign?: string;
  thumb?: string;
  type: number;
  raw_url?: string;
}

export class TeraBoxService {
  /**
   * Tests connection to an Alist server hosting TeraBox
   */
  static async testAlistConnection(
    hostUrl: string,
    username?: string,
    password?: string
  ): Promise<{ version: string; status: string }> {
    const cleanHost = hostUrl.replace(/\/+$/, "");
    try {
      // 1. Try fetching public settings / info
      const res = await fetch(`${cleanHost}/api/public/settings`, {
        method: "GET",
      });

      if (!res.ok) {
        throw new Error(`Alist server returned HTTP ${res.status}`);
      }

      const data = await res.json();
      return {
        version: data?.data?.version || "Alist v3",
        status: "online",
      };
    } catch (err: any) {
      throw new Error(
        `Could not reach Alist server at ${cleanHost}. Ensure Alist is running. (${err.message})`
      );
    }
  }

  /**
   * Lists files in an Alist folder (e.g. /TeraBox/Movies)
   */
  static async listAlistPath(
    hostUrl: string,
    dirPath: string = "/",
    token?: string
  ): Promise<AlistFileItem[]> {
    const cleanHost = hostUrl.replace(/\/+$/, "");
    const res = await fetch(`${cleanHost}/api/fs/list`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: token } : {}),
      },
      body: JSON.stringify({
        path: dirPath,
        password: "",
        page: 1,
        per_page: 100,
        refresh: false,
      }),
    });

    if (!res.ok) {
      throw new Error(`Failed to list Alist folder: ${res.status}`);
    }

    const json = await res.json();
    if (json.code !== 200) {
      throw new Error(json.message || "Alist listing error");
    }

    return json.data?.content || [];
  }

  /**
   * Generates a direct stream URL from Alist for TeraBox files
   */
  static getStreamUrl(hostUrl: string, filePath: string): string {
    const cleanHost = hostUrl.replace(/\/+$/, "");
    const cleanPath = filePath.startsWith("/") ? filePath : `/${filePath}`;
    // Alist direct streaming path
    return `${cleanHost}/d${cleanPath}`;
  }
}
