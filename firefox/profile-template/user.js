// Console Browser profile preferences. Copied into the profile on every launch.
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);   // load chrome/userChrome.css
user_pref("browser.fullscreen.autohide", false);       // keep tab strip + toolbar visible in full screen
user_pref("browser.toolbars.bookmarks.visibility", "never");
user_pref("browser.uidensity", 0);
user_pref("browser.tabs.warnOnClose", false);
user_pref("browser.startup.page", 1);                  // open the home page (our Start page)
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.aboutwelcome.enabled", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("datareporting.policy.dataSubmissionPolicyBypassNotification", true);
user_pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
user_pref("browser.tabs.firefox-view", false);
user_pref("sidebar.revamp", false);
user_pref("sidebar.verticalTabs", false);
user_pref("layout.css.prefers-color-scheme.content-override", 0);   // dark
// Let the controller work on addons.mozilla.org too, so extensions can be installed from the couch.
user_pref("extensions.webextensions.restrictedDomains", "");
user_pref("privacy.resistFingerprinting.block_mozAddonManager", true);
// Keep the controller add-on's settings (favorites, cursor speed) between launches.
user_pref("extensions.webextensions.keepStorageOnUninstall", true);
user_pref("extensions.webextensions.keepUuidOnUninstall", true);
