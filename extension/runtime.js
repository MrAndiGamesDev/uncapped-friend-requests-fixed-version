/**
 * Holds the selectors used to target friend count elements in the DOM
 */
class GetFriendCountSelectors {
    static friendHref = 'a[href*="friends"]';

    static targetSelectors = [
        `${this.friendHref} div.foundation-web-badge span`,
        `${this.friendHref} span.friend-count`,
        `${this.friendHref} .nav-menu-item-text + span`
    ];
}

/**
 * Handles all UI-related DOM manipulations, such as updating friend counts
 * and waiting for elements to be available in the DOM.
 */
class DOMUtility {
    static updateLeftNavFriendsCount(count) {
        const displayCount = typeof count === 'number'? count.toLocaleString(): String(count);

        for (const selector of GetFriendCountSelectors.targetSelectors) {
            const element = document.querySelector(selector);
            if (element && element.textContent !== displayCount) {
                element.textContent = displayCount;
                element.setAttribute('id', 'friendSubLeftNav');
                break;
            }
        }
    }

    static waitForElm(selector) {
        return new Promise((resolve) => {
            const existing = document.querySelector(selector);

            if (existing) {
                return resolve(existing);
            }

            const observer = new MutationObserver(() => {
                const element = document.querySelector(selector);
                if (element) {
                    resolve(element);
                    observer.disconnect();
                }
            });

            observer.observe(document.body, {
                childList: true,
                subtree: true
            });
        });
    }
}

/**
 * Handles communication with the background script.
 */
class ExtensionMessenger {
    static async sendMessage(message) {
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage(message, (response) => {
                if (chrome.runtime.lastError) {
                    reject(chrome.runtime.lastError);
                } else {
                    resolve(response);
                }
            });
        });
    }
}

/**
 * Handles URL pattern matching.
 */
class URLUtility {
    static isFriendRequestPage() {
        const url = window.location.href;
        return (
            url.startsWith("https://www.roblox.com/users/") &&
            url.includes("friends#!/friend-requests")
        );
    }
}

/**
 * Monitors DOM changes and reapplies friend count updates.
 */
class FriendCountObserver {
    static observer = null;
    static lastCount = 0;

    static init(initialCount) {
        this.lastCount = initialCount;

        if (this.observer) return;

        this.observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                const selectors = GetFriendCountSelectors.targetSelectors;
                const hasAddedNodes = Array.from(mutation.addedNodes).some(
                    (node) =>
                        node.nodeType === 1 &&
                        selectors.some(
                            (selector) =>
                                node.matches(selector) ||
                                node.querySelector(selector)
                        )
                );

                if (hasAddedNodes && this.lastCount > 0) {
                    DOMUtility.updateLeftNavFriendsCount(this.lastCount);
                    break;
                }
            }
        });

        this.observer.observe(document.body, {
            childList: true,
            subtree: true
        });
    }

    static updateLastCount(count) {
        this.lastCount = count;
    }
}

/**
 * Main application controller.
 */
class AppController {
    static updateInterval = null;

    static async start() {
        await this.refresh();

        this.updateInterval = window.setInterval(
            () => this.refresh(),
            1000
        );

        window.addEventListener("beforeunload", () => {
            if (this.updateInterval) {
                clearInterval(this.updateInterval);
            }
        });
    }

    static async refresh() {
        try {
            const response = await ExtensionMessenger.sendMessage({
                action: "start"
            });

            const count = response?.req;
            const numCount = typeof count === 'number' ? count : parseInt(String(count), 10) || 0;

            FriendCountObserver.init(numCount);
            FriendCountObserver.updateLastCount(numCount);

            this.updateUI(count);
        } catch (err) {
            console.error("Refresh failed:", err);
        }
    }

    static updateUI(count) {
        const formatted = typeof count === 'number'? count.toLocaleString(): String(count);

        // 1. Update notification badges
        const badges = document.getElementsByClassName(
            "notification-blue notification"
        );

        if (badges.length > 0) {
            const element = badges[0]
            if (element) {
                badges[0].textContent = formatted;
                badges[0].setAttribute('id', 'friendSub');
            }
        }

        // 2. Update left navigation friend count
        DOMUtility.updateLeftNavFriendsCount(count);

        // 3. Update subtitle on friend requests page
        if (URLUtility.isFriendRequestPage()) {
            DOMUtility.waitForElm(".friends-subtitle").then((elm) => {
                if (elm?.textContent.includes("Requests")) {
                    this.updateSubtitle(elm, formatted);
                }
            });
        }
    }

    static updateSubtitle(container, formattedCount) {
        const display = `(${formattedCount})`;

        const countSpan = container.querySelector(
            'span[class*="count"], span[class*="number"]'
        );

        if (countSpan) {
            countSpan.textContent = display;
            return;
        }

        const regex = /\([\d,]+\+?\)/;

        if (regex.test(container.textContent)) {
            container.innerHTML = container.innerHTML.replace(
                regex,
                display
            );
        } else {
            const span = document.createElement('span');
            span.className = 'text-secondary';
            span.textContent = display;
            container.appendChild(span);
        }
    }
}

// Execution entry point
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
        AppController.start();
    });
} else {
    AppController.start();
}