import type { ContentCommand, ContentPingAck } from '@wis/shared-types';
import {
  handleExtensionMessage,
  toggleToolbarOnTab,
  type BackgroundAdapter,
  type TabInfo,
} from './controller.js';

const DEFAULT_ACTION_TITLE = 'Toggle Web Inspector Studio';

const chromeAdapter: BackgroundAdapter = {
  storage: {
    get: (keys) => chrome.storage.local.get(keys),
    set: (items) => chrome.storage.local.set(items),
  },
  async queryActiveTab(): Promise<TabInfo | undefined> {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    return tab ? { id: tab.id, url: tab.url } : undefined;
  },
  async sendTabCommand(tabId: number, command: ContentCommand): Promise<ContentPingAck | void> {
    return chrome.tabs.sendMessage<ContentCommand, ContentPingAck | void>(tabId, command);
  },
  async injectContentScript(tabId: number): Promise<void> {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
  },
  async setTabWarningBadge(tabId: number, title: string): Promise<void> {
    await chrome.action.setBadgeText({ tabId, text: '!' });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#d97706' });
    await chrome.action.setTitle({ tabId, title });
  },
  async clearTabBadge(tabId: number): Promise<void> {
    await chrome.action.setBadgeText({ tabId, text: '' });
    await chrome.action.setTitle({ tabId, title: DEFAULT_ACTION_TITLE });
  },
};

chrome.action.onClicked.addListener((tab) => {
  void toggleToolbarOnTab(chromeAdapter, { id: tab.id, url: tab.url });
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'toggle-toolbar') return;
  void (async () => {
    const activeTab = await chromeAdapter.queryActiveTab();
    await toggleToolbarOnTab(chromeAdapter, activeTab);
  })();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    void chromeAdapter.clearTabBadge(tabId);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id && sender.id !== chrome.runtime.id) return false;
  void (async () => {
    const response = await handleExtensionMessage(chromeAdapter, message);
    sendResponse(response);
  })();
  return true;
});

if (__TEST__) {
  (
    globalThis as typeof globalThis & {
      __wisTestToggleActiveTab?: (targetUrl?: string) => Promise<unknown>;
    }
  ).__wisTestToggleActiveTab = async (targetUrl?: string) => {
    const activeTab = targetUrl
      ? (await chrome.tabs.query({})).find((t) => t.url === targetUrl)
      : await chromeAdapter.queryActiveTab();
    return toggleToolbarOnTab(chromeAdapter, activeTab);
  };
}
