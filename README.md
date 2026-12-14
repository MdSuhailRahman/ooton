# OOton 1.2.6

OOton is a desktop browser built with React, TypeScript, CSS and Electron.

Tab groups, a list of recently closed tabs for each profile, and controls that move out of the way when they cover page content.

## Explore the CSS

Start with [the wallpaper grid](src/personal-wallpapers.css). The columns use `repeat(auto-fill, minmax(...))` to fit as many preview cards as the window can hold. The `aspect-ratio` rule gives the previews a common shape. Look for `wallpaper-grid` in [the React component](src/PersonalWallpapers.tsx) to see where those styles are used.

- [Glass surfaces](src/glass-material.css) use custom properties to vary the contrast between the controls and the wallpaper.
- [Responsive layout](src/mobile.css) uses a media query to move the toolbar to the bottom of narrow windows.
- [The main component](src/App.tsx) imports the styles and brings together the browser controls.
- [Tab controls](src/tab-tools.css) use transforms and opacity to hide and reveal the sidebars.

## Run locally

Use Node.js 22 or newer and npm. The desktop build is intended for Apple silicon and uses the Xcode command-line tools for the native Mac helpers.

```sh
npm ci
npm test
npm run build
npm start
```

The source archive excludes developer signing keys, browser data and machine-specific output. Local test examples and paths are generic. The optional visual tutor requires its own model files. Third-party notices are in [vendor](vendor/). The included website is a development template. See the [release page](https://github.com/MdSuhailRahman/ooton/releases) for published builds.
