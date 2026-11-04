# Navigation and page headers

The regular app and `/local` use the same navigation layout.

| Page | Top navigation |
| --- | --- |
| Search home, search results, Recommended, Following | Rebur header, account controls, and main tabs |
| Posts, profiles, saved posts, settings, direct analytics links | Shared sticky back bar with a page title; no Rebur header or main tabs underneath |
| Unavailable pages and route errors | Shared back bar, including when the content cannot load |
| Dialogs and reply sheets | Their own close or thread controls; the underlying page keeps its navigation |

`PageBar` owns the back button, spacing, title, and optional page actions. It stays in document flow, uses an opaque background, and remains visible during scrolling. Mobile back buttons have a 44-pixel target. Detail pages omit the browsing footer.

Back follows the app's navigation history. A direct link with no app history falls back to the configured homepage, preserving `/local`. A settings section goes back to the settings list before leaving settings. Returning with Back restores the earlier page's scroll position. Settings render only the current list or section, with ordinary document scrolling rather than overlapping panels.

Browser verification covers post → profile → post → feed, settings section → settings → feed, saved posts, direct settings links without prior app history, and mobile layouts. The shared implementation applies to both app modes.
