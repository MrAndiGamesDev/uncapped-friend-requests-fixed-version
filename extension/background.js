class RobloxAPIService {
  /** 
   * Configuration
   */
  static cacheDuration = 60000;
  static lastFetchTime = 0;

  static cachedCount = null;
  static activeFetchPromise = null;

  /**
   * Detects if the user has a slow connection.
   */
  static isConnectionSlow() {
    const nav = navigator;
    const connection = nav.connection || nav.mozConnection || nav.webkitConnection;

    if (connection) {
      if (connection.saveData === true) return true;

      const slowNetwork = ['slow-2g', '2g', '3g']

      if (slowNetwork.includes(connection.effectiveType)) {
        return true;
      }

      if (connection.rtt && connection.rtt > 500) {
        return true;
      }
    }

    return false;
  }

  /**
   * Retrieves the Roblox cookie string from browser storage.
   */
  static async getRobloxCookie(cookieStoreId) {
    const query = { domain: "roblox.com" };

    if (cookieStoreId) {
      query.storeId = cookieStoreId;
    }

    const cookies = await chrome.cookies.getAll(query);

    const isAuthenticated = cookies.find(
      (c) => c.name === ".ROBLOSECURITY"
    );

    if (!isAuthenticated) {
      throw new Error("User is not authenticated.");
    }

    return cookies
      .map((c) => `${c.name}=${c.value}`)
      .join('; ');
  }

  /**
   * Makes a request to the Roblox API.
   */
  static async callRobloxAPI(endpoint, cookie, method = "GET") {
    const response = await fetch(endpoint, {
      method,
      headers: {
        "Cookie": cookie,
        "Content-Type": "application/json"
      }
    });

    if (!response.ok) {
      throw new Error(`Roblox API (${method}) failed: ${response.status}`);
    }

    return await response.json();
  }

  /**
   * Retrieves all friend requests using pagination.
   */
  static async executeFetch(cookie) {
    let total = 0;
    let safetyCounter = 0;
    let maxPages = 100;
    
    let cursor = null;
    
    do {
      try {
        const cursorParam = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
        const url = `https://friends.roblox.com/v1/my/friends/requests?limit=100&sortOrder=Desc${cursorParam}`;
        const res = await this.callRobloxAPI(url, cookie);

        if (!res || !Array.isArray(res.data)) {
          console.warn("[RobloxAPIService] Unexpected API payload structure.");
          break;
        }

        total += res.data.length;

        if (res.data.length === 0) {
          break;
        }

        const nextCursor = res.nextPageCursor;

        if (nextCursor === cursor) {
          break;
        }

        cursor = nextCursor;
        safetyCounter++;

        if (safetyCounter >= maxPages) {
          console.warn(
            `[RobloxAPIService] Reached hard pagination cap of ${maxPages} pages.`
          );
          break;
        }

      } catch (error) {
        console.error(
          `[RobloxAPIService] Loop error at page ${safetyCounter}:`,
          error.message
        );
        break;
      }
    } while (cursor !== null);

    return total;
  }

  /**
   * Network-aware, cached and single-flight friend request counter.
   */
  static async fetchTotalFriendRequestCount(cookie, force = false) {
    const now = Date.now();
    const isSlow = this.isConnectionSlow();

    // Connection-aware fast fallback
    if (isSlow && this.cachedCount !== null) {
      return this.cachedCount;
    }

    // Cache expiry validation
    if (
      !force &&
      this.cachedCount !== null &&
      now - this.lastFetchTime < this.cacheDuration
    ) {
      return this.cachedCount;
    }

    // Single-flight lock
    if (this.activeFetchPromise) {
      console.info(
        "[RobloxAPIService] Concurrency detected. Merging request into active pipeline thread."
      );

      return this.activeFetchPromise;
    }

    // Construct single execution thread
    this.activeFetchPromise = (async () => {
      const timeoutThreshold = isSlow ? 5000 : 10000;

      const timeoutId = setTimeout(() => {
        console.warn(
          "[RobloxAPIService] Request timeout exceeded threshold."
        );
      }, timeoutThreshold);

      try {
        const freshTotal = await this.executeFetch(cookie);
        clearTimeout(timeoutId);
        this.cachedCount = freshTotal;
        this.lastFetchTime = Date.now();
        return freshTotal;
      } catch (err) {
        clearTimeout(timeoutId);
        const isTimeout = err.name === 'AbortError';
        console.warn(
          `[RobloxAPIService] Fetch failure handled. Reason: ${
            isTimeout ? 'Timeout' : err.message
          }`
        );
        return this.cachedCount !== null ? this.cachedCount : 0;
      }
    })();

    try {
      return await this.activeFetchPromise;
    } finally {
      this.activeFetchPromise = null;
    }
  }
}

class EventListeners {
  static init() {
    this.onMessage();
    this.onInstalled();
  }

  static onMessage() {
    chrome.runtime.onMessage.addListener(
      (request, sender, sendResponse) => {
        if (request.action === "start") {
          (async () => {
            try {
              const storeId = sender.tab?.cookieStoreId;
              const cookie = await RobloxAPIService.getRobloxCookie(storeId);
              const count = await RobloxAPIService.fetchTotalFriendRequestCount(
                cookie
              );
              sendResponse({ req: count });
            } catch (err) {
              sendResponse({ req: `Error: ${err.message}` });
            }
          })();
          return true;
        }
      }
    );
  }

  static onInstalled() {
    chrome.runtime.onInstalled.addListener(async (details) => {
      if (details.reason === chrome.runtime.OnInstalledReason.INSTALL) {
        try {
          await RobloxAPIService.getRobloxCookie();

          // Create the tab
          const tab = await chrome.tabs.create({
            url: "https://www.roblox.com/home"
          });

          // Wait for the page to finish loading
          chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
            if (tabId === tab.id && info?.status === 'complete') {
              chrome.tabs.onUpdated.removeListener(listener);

              chrome.scripting.executeScript({
                target: { tabId: tab.id },

                func: async function injectOnBoardingModal() {
                  if (document.getElementById("uncapped-friend-requests-modal")) {
                    return;
                  }

                  const isDark = document.body.classList.contains('dark-theme') || document.documentElement.classList.contains('dark-theme');

                  const modalContainer = document.createElement('div');
                  const shadow = modalContainer.attachShadow({ mode: 'open' });

                  const imageUrl = chrome.runtime.getURL(
                    'icons/icon-128.png'
                  );

                  const chromeWebStoreURL = "";

                  shadow.innerHTML = `
                    <div class="overlay" id="modal-overlay">
                      <div class="modal-card" id="modal-card">
                        <div class="header">
                          Welcome to Uncapped Friend Requests!
                        </div>

                        <div class="content">
                          <div class="icon-header">
                            <img
                              class="brand-image"
                              src="${imageUrl}"
                              alt="Logo"
                            >
                          </div>

                          <p class="main-text">
                            Thanks for installing
                            <b class="highlight">Uncapped Friend Requests</b>!
                            <br>
                            Your standard friend limit has now been lifted.
                          </p>

                          <p class="sub-text">
                            You can manage this feature on your friend requests page.
                          </p>

                          <p class="sub-text">
                            If you like the extension please give it a review
                            on the
                            <a href="${chromeWebStoreURL}" target="_blank">
                              Chrome web store!
                            </a>
                          </p>
                        </div>

                        <div class="actions">
                          <button class="btn-secondary" id="open-friends-btn">
                            Go to Friends
                          </button>

                          <button class="btn-primary" id="close-btn">
                            Okay
                          </button>
                        </div>
                      </div>
                    </div>

                    <style>
                      :host {
                        --bg-card: ${isDark ? '#232527' : '#ffffff'};
                        --bg-overlay: ${isDark ? 'rgba(0, 0, 0, 0.75)' : 'rgba(25, 25, 25, 0.6)'};
                        --bg-header: ${isDark ? '#2b2d2f' : '#f2f4f5'};
                        --text-header: ${isDark ? '#ffffff' : '#191b1d'};
                        --text-main: ${isDark ? '#bdbebe' : '#393b3d'};
                        --text-sub: ${isDark ? '#adb0b1' : '#656667'};
                        --highlight-color: ${isDark ? '#ffffff' : '#000000'};
                        --border-color: ${isDark ? '#393b3d' : '#dee1e3'};
                        --btn-primary-bg: rgb(51, 95, 255);
                        --btn-secondary-bg: ${isDark ? '#393b3d' : '#e3e5e7'};
                      }

                      @keyframes fadeIn {
                        from { opacity: 0; }
                        to { opacity: 1; }
                      }

                      @keyframes fadeOut {
                        from { opacity: 1; }
                        to { opacity: 0; }
                      }

                      @keyframes popIn {
                        from {
                          opacity: 0;
                          transform: scale(0.8);
                        }
                        to {
                          opacity: 1;
                          transform: scale(1);
                        }
                      }

                      @keyframes popOut {
                        from {
                          opacity: 1;
                          transform: scale(1);
                        }
                        to {
                          opacity: 0;
                          transform: scale(0.8);
                        }
                      }

                      .overlay {
                        position: fixed;
                        inset: 0;
                        background: var(--bg-overlay);
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        z-index: 2147483647;
                        font-family: 'HCo Gotham SSm', Arial, sans-serif;
                        animation: fadeIn 0.2s ease-out forwards;
                      }

                      .modal-card {
                        background: var(--bg-card);
                        color: var(--text-main);
                        width: 400px;
                        border-radius: 8px;
                        box-shadow: 0 8px 32px rgba(0,0,0,0.4);
                        overflow: hidden;
                        border: 1px solid var(--border-color);
                        animation: popIn 0.3s cubic-bezier(0.3, 0.5, 0, 1.15) forwards;
                      }

                      .overlay.closing {
                        animation: fadeOut 0.15s ease-in forwards;
                      }

                      .modal-card.closing {
                        animation: popOut 0.15s ease-in forwards;
                      }

                      .header {
                        padding: 15px;
                        text-align: center;
                        font-size: 16px;
                        font-weight: 700;
                        background: var(--bg-header);
                        color: var(--text-header);
                        border-bottom: 1px solid var(--border-color);
                      }

                      .content {
                        padding: 25px;
                        text-align: center;
                      }

                      .brand-image {
                        width: 80px;
                        height: 80px;
                        margin-bottom: 15px;
                        border-radius: 12px;
                      }

                      .main-text {
                        font-size: 15px;
                        margin-bottom: 10px;
                        line-height: 1.4;
                      }

                      .sub-text {
                        font-size: 13px;
                        color: var(--text-sub);
                      }

                      .actions {
                        padding: 0 25px 25px;
                        display: flex;
                        gap: 10px;
                      }

                      button {
                        flex: 1;
                        padding: 10px;
                        border-radius: 8px;
                        border: none;
                        font-weight: 600;
                        cursor: pointer;
                        font-size: 14px;
                        transition: transform 0.1s ease, background 0.1s ease;
                        user-select: none;
                      }

                      button:active {
                        transform: scale(0.95);
                      }

                      .btn-primary {
                        background: var(--btn-primary-bg);
                        color: #fff;
                      }

                      .btn-secondary {
                        background: var(--btn-secondary-bg);
                        color: var(--text-header);
                        border: 1px solid var(--border-color);
                      }

                      .btn-secondary:hover {
                        opacity: 0.8;
                      }
                    </style>
                  `;

                  modalContainer.id = "uncapped-friend-requests-modal";
                  document.body.appendChild(modalContainer);

                  const card = shadow.getElementById('modal-card');
                  const overlay = shadow.getElementById('modal-overlay');

                  /**
                   * Close modal logic
                   */
                  const closeModal = (callBack) => {
                    card?.classList.add('closing');
                    overlay?.classList.add('closing');
                    setTimeout(() => {
                      modalContainer.remove();
                      if (typeof callBack === 'function') {
                        callBack();
                      }
                    }, 150);
                  };

                  shadow.getElementById('close-btn')?.addEventListener(
                    'click',
                    () => closeModal()
                  );

                  shadow.getElementById('open-friends-btn')?.addEventListener(
                    'click',
                    () => {
                      closeModal(() => {
                        window.location.href =
                          "https://www.roblox.com/users/friends#!/friend-requests";
                      });
                    }
                  );
                }
              });
            }
          });
        } catch {
          await chrome.tabs.create({
            url: "https://www.roblox.com/login"
          });
        }
      }
    });
  }
}

EventListeners.init();