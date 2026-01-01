# D-Sphere - 3D Vault Visualization for Obsidian

Navigate your Obsidian vault in 3D space. Notes become nodes on a sphere, connected by links, colored by folder.

![D-Sphere Demo](demo.gif)

## Features

- **3D Sphere Visualization** - Your notes mapped onto a navigable sphere
- **Golden Spiral Distribution** - Even node placement using Fibonacci sequence
- **Connection Lines** - Links between notes visualized as lines
- **Folder Coloring** - Notes colored by their folder for quick orientation
- **Size by Connectivity** - Well-connected notes appear larger
- **Click to Open** - Click any node to open the file
- **Drag to Rotate** - Explore your vault spatially
- **Scroll to Zoom** - Get closer or see the whole picture

## Installation

### From Obsidian Community Plugins (coming soon)

1. Open Settings → Community Plugins
2. Search for "D-Sphere"
3. Install and enable

### Manual Installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest release
2. Create folder: `<vault>/.obsidian/plugins/d-sphere/`
3. Copy the files into the folder
4. Enable the plugin in Settings → Community Plugins

### Development

```bash
# Clone the repo
git clone https://github.com/sum1namedjon/obsidian-d-sphere.git
cd obsidian-d-sphere

# Install dependencies
npm install

# Build (one-time)
npm run build

# Or watch for changes during development
npm run dev
```

## Usage

1. Click the globe icon in the ribbon, or
2. Use command palette: "D-Sphere: Open D-Sphere View"

### Controls

| Action | Control |
|--------|---------|
| Rotate | Click and drag |
| Zoom | Scroll wheel |
| Open file | Click a node |

## Settings

- **Node size** - Base size of nodes (larger = more visible)
- **Auto-rotate** - Gentle rotation when idle
- **Show orphan notes** - Include notes with no links
- **Color by folder** - Color nodes by their containing folder

## Philosophy

This plugin emerged from the [D-Theory framework](https://github.com/sum1namedjon/sum1namedjon) - the idea that knowledge exists in dimensional space, and navigation benefits from spatial intuition.

The sphere represents ∃ 1 (existence as unity), with notes as ∈ (elements inside). Links are the ⇌ (bidirectional flow) between them.

## Contributing

Issues and PRs welcome at [github.com/sum1namedjon/obsidian-d-sphere](https://github.com/sum1namedjon/obsidian-d-sphere)

## License

MIT

---

*ε > 0*
