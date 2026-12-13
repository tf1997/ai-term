import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const sourceSvg = 'src-tauri/icons/icon.svg'
const frontendSvg = 'frontend/public/icon.svg'
const sourceIcon = 'src-tauri/icons/icon.png'
const icoOutput = 'src-tauri/icons/icon.ico'
const icnsOutput = 'src-tauri/icons/icon.icns'

const pngOutputs = [
  { size: 1024, path: 'frontend/public/icon.png' },
  { size: 512, path: 'src-tauri/icons/icon-512.png' },
  { size: 256, path: 'src-tauri/icons/icon-256.png' },
  { size: 256, path: 'src-tauri/icons/128x128@2x.png' },
  { size: 128, path: 'src-tauri/icons/128x128.png' },
  { size: 32, path: 'src-tauri/icons/32x32.png' }
]
const icoSizes = [16, 24, 32, 48, 64, 128, 256]
const icnsEntries = [
  { name: 'icon_16x16.png', size: 16 },
  { name: 'icon_16x16@2x.png', size: 32 },
  { name: 'icon_32x32.png', size: 32 },
  { name: 'icon_32x32@2x.png', size: 64 },
  { name: 'icon_128x128.png', size: 128 },
  { name: 'icon_128x128@2x.png', size: 256 },
  { name: 'icon_256x256.png', size: 256 },
  { name: 'icon_256x256@2x.png', size: 512 },
  { name: 'icon_512x512.png', size: 512 },
  { name: 'icon_512x512@2x.png', size: 1024 }
]

const buildAll = process.argv.includes('--all')
const fromSvg = process.argv.includes('--from-svg') || buildAll

const tempDir = mkdtempSync(join(tmpdir(), 'ai-term-icons-'))
try {
  if (fromSvg && existsSync(sourceSvg)) {
    copyFileSync(sourceSvg, frontendSvg)
    const chrome = findChrome()
    if (chrome) {
      renderSvgToPng(chrome, resolve(sourceSvg), resolve(sourceIcon), 1024, tempDir)
    } else if (!existsSync(sourceIcon)) {
      throw new Error('Could not find Chrome/Chromium to rasterize icon.svg and no fallback icon.png exists.')
    }
  }

  if (buildAll) {
    for (const output of pngOutputs) {
      resizePng(sourceIcon, output.path, output.size)
    }
    buildMacIcns(tempDir)
  }

  const icoImages = icoSizes.map((size) => {
    const path = join(tempDir, `icon-${size}.png`)
    resizePng(sourceIcon, path, size)
    return { size, png: readFileSync(path) }
  })
  writeFileSync(icoOutput, encodeIco(icoImages))
} finally {
  rmSync(tempDir, { recursive: true, force: true })
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
  ].filter(Boolean)
  return candidates.find((candidate) => existsSync(candidate)) || null
}

function renderSvgToPng(chromePath, svgPath, outPngPath, size, scratchDir) {
  const svgContent = readFileSync(svgPath, 'utf8')
  const htmlPath = join(scratchDir, `render-${size}-${Math.random().toString(16).slice(2)}.html`)
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: ${size}px; height: ${size}px; overflow: hidden; background: transparent; }
  svg { display: block; width: ${size}px; height: ${size}px; }
</style>
</head>
<body>${svgContent}</body>
</html>`
  writeFileSync(htmlPath, html)

  const result = spawnSync(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      `--window-size=${size},${size}`,
      '--default-background-color=00000000',
      `--screenshot=${outPngPath}`,
      pathToFileURL(htmlPath).href
    ],
    { stdio: 'pipe' }
  )
  if (result.status !== 0 || !existsSync(outPngPath)) {
    const stderr = result.stderr.toString().trim()
    throw new Error(stderr || `Headless Chrome failed while rendering ${outPngPath}`)
  }
}

function buildMacIcns(scratchDir) {
  if (process.platform !== 'darwin') return
  const chrome = findChrome()
  const iconsetDir = join(scratchDir, 'icon.iconset')
  mkdirSync(iconsetDir, { recursive: true })

  let macMasterPng = resolve(sourceIcon)
  if (chrome && existsSync(sourceSvg)) {
    const rawSvg = readFileSync(sourceSvg, 'utf8')
    const innerMatch = rawSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i)
    if (innerMatch) {
      // Apple HIG macOS icon template: 824x824 squircle centered in 1024x1024 transparent canvas with subtle ambient shadow
      const paddedSvgPath = join(scratchDir, 'macos-hig-icon.svg')
      const paddedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <filter id="macos-dock-shadow" x="30" y="30" width="964" height="964" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="16" stdDeviation="20" flood-color="#0f172a" flood-opacity="0.18"/>
      <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#0f172a" flood-opacity="0.10"/>
    </filter>
  </defs>
  <g filter="url(#macos-dock-shadow)">
    <g transform="translate(100 100) scale(0.8046875)">
      ${innerMatch[1]}
    </g>
  </g>
</svg>`
      writeFileSync(paddedSvgPath, paddedSvg)
      macMasterPng = join(scratchDir, 'macos-master-1024.png')
      renderSvgToPng(chrome, paddedSvgPath, macMasterPng, 1024, scratchDir)
    }
  }

  for (const entry of icnsEntries) {
    resizePng(macMasterPng, join(iconsetDir, entry.name), entry.size)
  }

  const result = spawnSync('iconutil', ['-c', 'icns', iconsetDir, '-o', icnsOutput], {
    stdio: 'pipe'
  })
  if (result.status !== 0) {
    const stderr = result.stderr.toString().trim()
    throw new Error(stderr || `iconutil failed while generating ${icnsOutput}`)
  }
}

function resizePng(source, target, size) {
  if (source === target && size === 1024) return
  if (size === 1024) {
    copyFileSync(source, target)
    return
  }

  const result = spawnSync('sips', ['-z', String(size), String(size), source, '--out', target], {
    stdio: 'pipe'
  })
  if (result.status !== 0) {
    const stderr = result.stderr.toString().trim()
    throw new Error(stderr || `sips failed while generating ${target}`)
  }
}

function encodeIco(images) {
  const headerSize = 6
  const entrySize = 16
  let offset = headerSize + images.length * entrySize
  const entries = []

  for (const image of images) {
    const entry = Buffer.alloc(entrySize)
    entry[0] = image.size >= 256 ? 0 : image.size
    entry[1] = image.size >= 256 ? 0 : image.size
    entry[2] = 0
    entry[3] = 0
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(image.png.length, 8)
    entry.writeUInt32LE(offset, 12)
    entries.push(entry)
    offset += image.png.length
  }

  const header = Buffer.alloc(headerSize)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)

  return Buffer.concat([header, ...entries, ...images.map((image) => image.png)])
}
