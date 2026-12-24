import { tick } from "./daily.js";
import { onChange } from "./platform.js";

chrome.runtime.onInstalled.addListener(tick);
chrome.runtime.onStartup.addListener(tick);
chrome.alarms.onAlarm.addListener(tick);
onChange(tick); // the popup only saves; the badge and the alarm follow from here

chrome.notifications.onClicked.addListener((id) => {
  chrome.notifications.clear(id);
  chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") });
});
