# OOton

Group related tabs, compare two pages side by side and keep your place when you switch tasks. OOton is a desktop browser for Windows and Mac.

**[Windows x64 · 1.2.6](https://github.com/MdSuhailRahman/ooton/releases/download/v1.2.6/OOton-1.2.6-Setup.exe)** · **[Mac with Apple silicon · 1.2.6](https://github.com/MdSuhailRahman/ooton/releases/download/v1.2.6/OOton-1.2.6-Mac.dmg)** · [Full source ZIP](https://github.com/MdSuhailRahman/ooton/releases/download/v1.2.6/OOton-1.2.6-Source.zip) · [Release notes and checksums](https://github.com/MdSuhailRahman/ooton/releases/tag/v1.2.6)

![OOton New Tab with floating Liquid Glass controls over the Venetian waterfront](liquid-glass.jpg)

## Explore the CSS

In OOton 1.2.6, [the React component](src/PersonalWallpapers.tsx#L124-L134) creates a card for each photo in Settings. The [wallpaper stylesheet](src/personal-wallpapers.css#L4-L14) arranges the cards in a grid. You can read both files on GitHub without installing OOton.

```css
.wallpaper-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(110px, 100%), 1fr));
  gap: 10px;
  margin: 6px 3px 8px;
}
```

When the window gets wider, CSS Grid fits more photo cards into each row. The cards share the remaining space. On a very narrow screen, the minimum width shrinks to fit the container. Try changing `110px` to `150px` to see how the number of columns changes.

The previews use `aspect-ratio: 16/10` and `object-fit: cover` so portrait and landscape photos fill the same frame without stretching. When you choose a photo, the button’s `aria-pressed` value changes to `true`. The CSS rule `.wallpaper-preview[aria-pressed=true]` gives that button an outline in the accent color.

[Explore all interface files](src/) · [See how the app puts the controls together](src/App.tsx) · [Read the desktop code](electron/)

## Liquid Glass

On New Tab, the controls stay in view. When the dock, tab rail or top-right controls cover part of a webpage, they move out of the way independently. Move the pointer to the nearest edge to bring them back, or choose **Pin Chrome** from the profile menu to keep them visible.

## Split View

Open a second page beside the first. Drag the divider to give a reference, article or video more room without switching tabs.

![Split View with New Tab on the left and Appearance settings on the right](split-view.jpg)

## Tab Groups

Right-click a tab and choose **Add to New Group**. Give it a name and choose Blue, Emerald, Amber, Rose or Violet. Click the group header to fold its tabs without closing them. Each profile keeps its own groups.

![OOton tab rail with Design and Research expanded and Media collapsed](tab-groups.jpg)

## Shortcuts

| Action | macOS | Windows |
| --- | --- | --- |
| Reopen a closed tab | ⌘ ⇧ T | Ctrl Shift T |
| Toggle Split View | ⌘ ⇧ S | Ctrl Shift S |
| Switch to a numbered tab | ⌥ 1–9 | Alt 1–9 |
| Pin or auto-hide the controls | ⌥ + Backslash | Alt + Backslash |
| Find a command | ⌘ K | Ctrl K |

Reopen restores the last 15 closed tabs per profile, one at a time. Page position depends on the site loading the same content again.

## Run the 1.2.6 source code

Use Node.js 22 or later and npm. For the Mac build, install the Xcode command-line tools for the native helpers. Run these commands in the project folder.

```sh
npm ci
npm test
npm run build
npm start
```

The optional visual tutor needs separate model files. [Third-party notices](vendor/) are included with the source.

## Install the 1.2.6 preview

The Windows installer is unsigned and has not been tested on a Windows PC. The Mac app has a local signature and has not been notarized by Apple. Check the download against the SHA-256 value on the release page before opening it. Stop if the hash differs or the system reports malware.

- **Windows** — Close OOton, run Setup and choose a destination folder.
- **macOS** — Open the DMG and drag OOton into Applications.

Choose **Check for Updates** in the OOton menu on macOS or the Help menu on Windows. OOton checks for newer releases, verifies the signed update details and installer hash, then opens the installer with your approval.

[Browse previous releases and their source code](https://github.com/MdSuhailRahman/ooton/releases)
