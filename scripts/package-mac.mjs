import { constants } from 'node:fs'
import {
  access, chmod, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile,
} from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {hardenFramework} from './mac-fuses.mjs'
import updates from '../electron/mac-updates.cjs'
import {publisher} from './local-publisher.mjs'
import {manifestName} from '../electron/local-release.cjs'
import passkeys from '../electron/passkeys.cjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const release = process.env.DEEPSEARCH_RELEASE_DIR ? path.resolve(process.env.DEEPSEARCH_RELEASE_DIR) : path.join(root, 'release')
const official = path.join(root, 'node_modules/electron/dist/Electron.app')
const appName = 'OOton'
const bundleId = 'local.ooton.browser'
const iconFile = 'OOton-Interlocking.icns'
const identity = process.env.DEEPSEARCH_SIGN_IDENTITY || '-'
const team = process.env.DEEPSEARCH_TEAM_ID || ''
if ((identity !== '-') !== Boolean(team) || (team && !/^[A-Z0-9]{10}$/.test(team))) throw Error('Set both the Apple signing identity and its ten-character team ID.')
const feed = process.env.OOTON_UPDATE_FEED ? updates.publisherFeed(process.env.OOTON_UPDATE_FEED) : null
if (feed && identity === '-') throw Error('A Developer ID signature is required for a release feed.')
const notary = process.env.OOTON_NOTARY_PROFILE
if (notary && identity === '-') throw Error('Notarization requires a Developer ID signature.')
if (feed && !notary) throw Error('Notarize the release before enabling its update feed.')
const timestamp = identity === '-' ? '--timestamp=none' : '--timestamp'
const archiveName = 'OOton-mac-arm64.zip'
const runtimeFiles = ['main.cjs','local-html.cjs','mac-updates.cjs','local-updates.cjs','local-release.cjs','profiles.cjs','profile-runtime.cjs','personal-photos.cjs','image-copy.cjs', 'site-media.cjs','privacy-shield.cjs','dangerous-sites.cjs','privacy-preload.cjs','private-navigation.cjs','favorite-icons.cjs','zoom-links.cjs','windows-vault.cjs','vault-prompt.html','vault-prompt.cjs', 'tab-url.cjs', 'preview-tabs.cjs', 'preload.cjs', 'guest.cjs','inline-logins.cjs', 'vault.cjs', 'downloads.cjs', 'news.cjs','verification.cjs','passkeys.cjs','device-auth.cjs','forecast.mjs','weather.cjs','qwen-screen.cjs','ocr-worker.cjs','qwen_reply.py','qwen_cpu.py']

function run(tool, args) {
  execFileSync(tool, args, { stdio: 'inherit' })
}

async function exists(file) {
  try { await access(file); return true }
  catch (error) { if (error.code === 'ENOENT') return false; throw error }
}

function updatePlist(file, values) {
  for (const [key, value] of Object.entries(values)) {
    run('/usr/bin/plutil', ['-replace', key, '-string', value, file])
  }
}

function sign(file, identifier, preserveEntitlements = false, entitlements) {
  const args = ['--force', timestamp, '--sign', identity, '--identifier', identifier]
  if (identity !== '-') args.push('--options', 'runtime')
  if (entitlements) args.push('--entitlements',entitlements)
  else if (preserveEntitlements) args.push('--preserve-metadata=entitlements')
  run('/usr/bin/codesign', [...args, file])
}

async function prepareFrameworks(contents) {
  const frameworks = path.join(contents, 'Frameworks')
  const entries = await readdir(frameworks)
  // Some Electron distributions contain linker-signed binaries without framework resource seals.
  for (const name of entries.filter(name => name.endsWith('.framework'))) {
    run('/usr/bin/codesign', ['--force', timestamp, '--sign', identity, ...(identity === '-' ? [] : ['--options','runtime']), '--preserve-metadata=entitlements', path.join(frameworks, name)])
  }
  const helpers = entries.filter(name => /^Electron Helper(?: \(.+\))?\.app$/.test(name))
  if (!helpers.includes('Electron Helper (Renderer).app')) {
    throw new Error('The installed Electron bundle is missing its renderer helper.')
  }
  for (const originalName of helpers) {
    const original = originalName.slice(0, -4)
    const renamed = original.replace(/^Electron/, appName)
    const bundle = path.join(frameworks, renamed + '.app')
    await rename(path.join(frameworks, originalName), bundle)
    const binaries = path.join(bundle, 'Contents', 'MacOS')
    await rename(path.join(binaries, original), path.join(binaries, renamed))
    const role = original.match(/\((.+)\)/)?.[1].toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const identifier = bundleId + '.helper' + (role ? '.' + role : '')
    updatePlist(path.join(bundle, 'Contents', 'Info.plist'), {
      CFBundleExecutable: renamed, CFBundleName: renamed,
      CFBundleDisplayName: renamed, CFBundleIdentifier: identifier,
    })
    sign(bundle, identifier, true)
  }
}

async function writeRuntime(resources, pkg, local) {
  const app = path.join(resources, 'app')
  await mkdir(path.join(app, 'electron'), { recursive: true })
  await writeFile(path.join(app, 'package.json'), JSON.stringify({
    name: pkg.name, productName: pkg.productName, version: pkg.version, main: 'electron/main.cjs',
  }, null, 2) + '\n')
  for (const name of [...runtimeFiles,'chrome-import.cjs','qwen_tutor.py','visual-tutor.cjs','visual-plan.cjs','visual-page.cjs','visual-ink.css','shortcuts.cjs','productivity.cjs','productivity-page.cjs','pip.html','pip-preload.cjs']) {
    await copyFile(path.join(root, 'electron', name), path.join(app, 'electron', name))
  }
  run(process.execPath, [path.join(root,'scripts','build-threat-seed.cjs'), path.join(app,'electron','threat-domains.txt')])
  await cp(path.join(root,'vendor','screen-ocr'),path.join(app,'vendor','screen-ocr'),{recursive:true})
  for (const module of ['saxes','xmlchars']) {
    await cp(path.join(root,'node_modules',module),path.join(app,'node_modules',module),{recursive:true});
  }
  const dist = path.join(root, 'dist')
  const assistant = path.join(dist, 'page-assistant')
  const reader = path.join(dist,'screen-reader')
  const cpu = path.join(dist,'qwen-affine.dylib')
  await cp(dist, path.join(app, 'dist'), { recursive: true, filter: file => file !== assistant && file !== path.join(dist,'owner-auth') && file !== reader && file !== cpu })
  await copyFile(cpu,path.join(resources,'qwen-affine.dylib'))
  sign(path.join(resources,'qwen-affine.dylib'),bundleId+'.qwen-affine')
  const screenReader = path.join(resources,'screen-reader')
  await copyFile(reader,screenReader)
  await chmod(screenReader,0o755)
  sign(screenReader,bundleId+'.screen-reader')
  const photoKey=path.join(resources,'photo-key.node')
  const nodeHeaders=path.resolve(path.dirname(process.execPath),'../include/node')
  await access(path.join(nodeHeaders,'node_api.h'))
  run('/usr/bin/xcrun',['clang','-Os','-fobjc-arc','-bundle','-undefined','dynamic_lookup',
    '-target','arm64-apple-macos13.0','-DNAPI_VERSION=8','-I',nodeHeaders,
    '-framework','Foundation','-framework','Security',path.join(root,'electron/photo-key.m'),'-o',photoKey])
  sign(photoKey,bundleId+'.photo-key')
  if(process.env.OOTON_PUBLIC_CONFIG){
    await copyFile(process.env.OOTON_PUBLIC_CONFIG,path.join(app,'public-channel.json'))
    await copyFile(path.join(root,'electron/public-updates.cjs'),path.join(app,'electron/public-updates.cjs'))
  }
  if (local) {
    const swap=path.join(resources,'update-swap.node')
    run('/usr/bin/xcrun',['clang','-Os','-fobjc-arc','-bundle','-undefined','dynamic_lookup',
      '-target','arm64-apple-macos13.0','-DNAPI_VERSION=8','-I',nodeHeaders,
      '-framework','AppKit',path.join(root,'electron/update-swap.m'),'-o',swap])
    sign(swap,bundleId+'.update-swap')
    await writeFile(path.join(app,'local-channel.json'),JSON.stringify(local.config))
  }
  const auth=path.join(resources,'owner-auth')
  await copyFile(path.join(dist,'owner-auth'),auth)
  await chmod(auth,0o755)
  sign(auth,bundleId+'.owner-auth')
  if (feed) await writeFile(path.join(app,'release-channel.json'),JSON.stringify({feed}))
  if(team)await writeFile(path.join(app,'webauthn.json'),JSON.stringify({team}))
  if (await exists(assistant)) {
    const dest = path.join(resources, 'page-assistant')
    await copyFile(assistant, dest)
    await chmod(dest, 0o755)
    run('/usr/bin/lipo', ['-verify_arch', 'arm64', dest])
    sign(dest, bundleId + '.page-assistant')
  } else {
    console.log('Building with local text extraction. The optional Apple model helper is unavailable.')
  }
  const licenses = path.join(resources, 'licenses')
  await mkdir(licenses)
  await cp(path.join(root,'vendor','threat-list'),path.join(licenses,'threat-list'),{recursive:true})
  for (const name of ['LICENSE', 'LICENSES.chromium.html']) {
    const source = path.join(official, '..', name)
    if (await exists(source)) await copyFile(source, path.join(licenses, name))
  }
  for (const dependency of Object.keys(pkg.dependencies)) {
    const folder = path.join(root, 'node_modules', dependency)
    const names = await readdir(folder)
    const license = names.find(name => /^license(?:\.md|\.txt)?$/i.test(name))
    if (license) await copyFile(path.join(folder, license), path.join(licenses, dependency.replace(/[/@]/g, '_') + '.txt'))
  }
}

// Publish only after signature and ZIP validation. Keep the previous pair until
// both replacements succeed, and serialize the short rename transaction.
async function publish(stage, names) {
  const lock = path.join(release, '.deepsearch-publish')
  await mkdir(lock)
  const replaced = []
  const installed = []
  try {
    for (const name of names) {
      const dest = path.join(release, name)
      if (await exists(dest)) {
        await rename(dest, path.join(stage, 'previous-' + name))
        replaced.push(name)
      }
      await rename(path.join(stage, name), dest)
      installed.push(name)
    }
  } catch (error) {
    for (const name of installed.reverse()) await rename(path.join(release, name), path.join(stage, name))
    for (const name of replaced.reverse()) await rename(path.join(stage, 'previous-' + name), path.join(release, name))
    throw error
  } finally {
    await rm(lock, { recursive: true, force: true })
  }
}

async function packageApp() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error('Build this Apple silicon prototype using native arm64 Node.js on macOS.')
  }
  const donor = path.join(official, 'Contents', 'MacOS', 'Electron')
  if (!await exists(donor)) {
    throw new Error('Install the project dependencies with npm install to obtain the official Electron arm64 runtime.')
  }
  run('/usr/bin/lipo', ['-verify_arch', 'arm64', donor])
  const entry = path.join(root, 'dist', 'index.html')
  if (!await exists(entry)) throw new Error('Build the renderer with npm run build before packaging.')
  const html = await readFile(entry, 'utf8')
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map(match => match[1])
  if (!scripts.length || scripts.some(src => !/^\.\/assets\/[\w.-]+\.js$/.test(src))) {
    throw new Error('dist/index.html must load the compiled Vite renderer through relative asset paths.')
  }
  for (const src of scripts) await access(path.resolve(path.dirname(entry), src), constants.R_OK)
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  if(process.env.OOTON_PUBLIC_CONFIG){
    if(!process.env.DEEPSEARCH_RELEASE_DIR||release===path.join(root,'release')||feed)throw Error('Public builds require a separate output directory and channel')
  }
  const runtimeVersion = (await readFile(path.join(official,'..','version'),'utf8')).trim()
  const frameworkPlist = path.join(official,'Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/Info.plist')
  const installedVersion = execFileSync('/usr/bin/plutil',['-extract','CFBundleVersion','raw',frameworkPlist],{encoding:'utf8'}).trim()
  if (runtimeVersion !== pkg.devDependencies.electron || installedVersion !== runtimeVersion)
    throw Error('Electron framework version differs from the pinned dependency')
  await mkdir(release, { recursive: true })
  const stage = await mkdtemp(path.join(release, '.deepsearch-stage-'))
  const bundleName = appName + '.app'
  let buildDir
  let published = false
  try {
    // File providers can add FinderInfo while a bundle is being assembled in Documents.
    buildDir = await mkdtemp(path.join(tmpdir(), 'deepsearch-sign-'))
    const app = path.join(buildDir, bundleName)
    const contents = path.join(app, 'Contents')
    const resources = path.join(contents, 'Resources')
    // Finder metadata on the Electron download can prevent helper bundles from being signed.
    run('/usr/bin/ditto', ['--norsrc', '--qtn', official, app])
    await rm(path.join(resources, 'default_app.asar'), { force: true })
    await copyFile(path.join(root, 'assets', 'OOton.icns'), path.join(resources, iconFile))
    const local = !feed && identity==='-' && !process.env.DEEPSEARCH_RELEASE_DIR ? await publisher(root,release) : null
    await writeRuntime(resources, pkg, local)
    await hardenFramework(path.join(contents,'Frameworks','Electron Framework.framework','Versions','A','Electron Framework'))
    await prepareFrameworks(contents)
    await rename(path.join(contents, 'MacOS', 'Electron'), path.join(contents, 'MacOS', appName))
    const plist = path.join(contents, 'Info.plist')
    updatePlist(plist, {
      CFBundleDisplayName: pkg.productName, CFBundleName: pkg.productName, CFBundleExecutable: appName,
      CFBundleIdentifier: bundleId, CFBundleIconFile: iconFile,
      CFBundleShortVersionString: pkg.version, CFBundleVersion: pkg.version,
      NSCameraUsageDescription: 'Use the camera on websites you allow in OOton.',
      NSMicrophoneUsageDescription: 'Use the microphone on websites you allow in OOton.',
      NSRemovableVolumesUsageDescription: 'OOton reads your Qwen model and adapter from the external drive you connected.',
      LSApplicationCategoryType: 'public.app-category.productivity',
    })
    run('/usr/bin/plutil',['-replace','CFBundleURLTypes','-json',JSON.stringify([{
      CFBundleURLName:bundleId+'.web',CFBundleTypeRole:'Viewer',CFBundleURLSchemes:['http','https']
    }]),plist])
    run('/usr/bin/plutil', ['-replace', 'CFBundleDocumentTypes', '-json', JSON.stringify([{
      CFBundleTypeName: 'HTML document', CFBundleTypeRole: 'Viewer', LSHandlerRank: 'Alternate',
      LSItemContentTypes: ['public.html', 'public.xhtml'],
      CFBundleTypeExtensions: ['html', 'htm', 'xhtml'],
    }]), plist])
    // A compiled asset-catalog icon would take precedence over CFBundleIconFile.
    const keys = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist], { encoding: 'utf8' }))
    if ('CFBundleIconName' in keys) run('/usr/bin/plutil', ['-remove', 'CFBundleIconName', plist])
    let entitlements
    if(team){
      if(process.env.DEEPSEARCH_PROVISION)await copyFile(process.env.DEEPSEARCH_PROVISION,path.join(contents,'embedded.provisionprofile'))
      entitlements=path.join(buildDir,'deepsearch.entitlements.plist')
      const xml=execFileSync('/usr/bin/codesign',['-d','--entitlements',':-',official],{encoding:'utf8',stdio:['ignore','pipe','ignore']})
      await writeFile(entitlements,xml.includes('<plist')?xml:'<?xml version="1.0"?><plist version="1.0"><dict/></plist>')
      const base=JSON.parse(execFileSync('/usr/bin/plutil',['-convert','json','-o','-',entitlements],{encoding:'utf8'}))
      base['com.apple.security.device.camera']=true
      base['com.apple.security.device.audio-input']=true
      base['com.apple.security.cs.allow-jit']=true
      base['keychain-access-groups']=[passkeys.webAuthnGroup(team)]
      await writeFile(entitlements,JSON.stringify(base))
      run('/usr/bin/plutil',['-convert','xml1',entitlements])
    }
    sign(app, bundleId, true, entitlements)
    run('/usr/bin/codesign', ['--verify', '--strict', '--deep', '--verbose=2', app])
    if (notary) {
      const submission = path.join(buildDir,'notarization.zip')
      run('/usr/bin/ditto', ['-c','-k','--norsrc','--keepParent',app,submission])
      run('/usr/bin/xcrun', ['notarytool','submit',submission,'--keychain-profile',notary,'--wait'])
      run('/usr/bin/xcrun', ['stapler','staple',app])
      run('/usr/bin/xcrun', ['stapler','validate',app])
    }
    const archive = path.join(stage, archiveName)
    run('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--qtn', '--keepParent', app, archive])
    run('/usr/bin/unzip', ['-tq', archive])
    const stagedApp = path.join(stage, bundleName)
    try {
      await rename(app, stagedApp)
    } catch (error) {
      if (error.code !== 'EXDEV') throw error
      run('/usr/bin/ditto', ['--norsrc', '--qtn', app, stagedApp])
    }
    // Check every nested signature again. The synced folder can reattach its own FinderInfo.
    run('/usr/bin/codesign', ['--verify', '--deep', stagedApp])
    if (local) await local.write(stage,stagedApp,pkg.version)
    await publish(stage, [bundleName, archiveName,...(local?[manifestName]:[])])
    published = true
    console.log('Built ' + path.join(release, bundleName))
    console.log('Archived ' + path.join(release, archiveName))
  } finally {
    if (buildDir) await rm(buildDir, { recursive: true, force: true })
    const backups = (await readdir(stage)).filter(name => name.startsWith('previous-'))
    if (!published && backups.length) console.error('A previous release was retained in ' + stage)
    else await rm(stage, { recursive: true, force: true })
  }
}

packageApp().catch(error => { console.error(error.message); process.exitCode = 1 })
