# Brand

The Pleach mark is a branch, dark green, that grows up from the ground, is trained into a P along a light trellis of three posts and three wires, and goes on to the left along the middle wire. Every asset here is built from the shapes in `build.js`:

```sh
node brand/build.js
```

| File | Use |
| --- | --- |
| `mark.svg`, `mark-dark.svg`, `mark-mono.svg` | The mark on light, on dark, in black |
| `logo.svg`, `logo-dark.svg`, `logo-mono.svg` | Mark and wordmark |
| `mark-animated.svg` | The branch grows up and along the wires into the P; still with `prefers-reduced-motion` |
| `favicon.svg`, `favicon-32.png` | Favicon; the SVG follows the light or dark scheme |
| `avatar.png` | 512×512, for the GitHub organization and npm |
| `social.png` | 1280×640, the repository's social preview |

`pleach --help` prints the name in plain ASCII on a ground line, without the mark; it lives in `bin/pleach.js`.

Uploaded by hand, not by this script: `avatar.png` to the GitHub organization and the npm organization, `social.png` in the repository settings (Social preview).
